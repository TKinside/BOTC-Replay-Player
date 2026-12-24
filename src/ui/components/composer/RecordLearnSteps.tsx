import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import type { ComposerQuickNotePresets } from '../../hooks/useRecordComposer'
import { useLocale } from '../../hooks/useLocale'
import type { AppLocale } from '@/i18n'
import { localizeRoleName } from '@/lib/roleLocalization'
import { getFactionLabel } from '../../lib/factionColor'
import { getLearnOptions } from '../../lib/playerRecordActions'
import {
  playerOptionLabel,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { RoleChip } from '../RoleChip'
import { RoleMentionInput } from '../RoleMentionInput'
import { CompactSeatGrid } from './CompactSeatGrid'
import { QuickPresetChips } from './QuickPresetChips'
import { TruthHelperBanner } from './TruthHelperBanner'

interface Props {
  match: Match
  liveStatusSync: PlayerStatusSyncResult
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  learnNumberSuffixChips: readonly string[]
  pendingTruthHint?: AbilityTruthHint | null
  quickNotePresets?: ComposerQuickNotePresets
  showQuickDigits?: boolean
}

function resolveTruthPrefillAction(
  recordPicker: RecordComposerState['recordPicker'],
  hint: AbilityTruthHint | null | undefined,
  activePhasePlayers: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  dispatch: Dispatch<RecordComposerAction>,
  locale: AppLocale,
  t: ReturnType<typeof useLocale<'composer'>>['t'],
): { label: string; apply: () => void } | undefined {
  const prefill = hint?.prefill
  if (!prefill) return undefined

  if (recordPicker === 'learn-number' && prefill.kind === 'number') {
    return {
      label: prefill.suffix
        ? t('learnSteps.prefillNumber', {
            value: prefill.value,
            suffix: prefill.suffix,
          })
        : t('learnSteps.prefillNumberOnly', { value: prefill.value }),
      apply: () => {
        dispatch({ type: 'SET_LEARN_NUMBER_VALUE', value: prefill.value })
        if (prefill.suffix) {
          dispatch({ type: 'SET_LEARN_NUMBER_SUFFIX', value: prefill.suffix })
        }
      },
    }
  }

  if (recordPicker === 'learn-yes-no' && prefill.kind === 'yes-no') {
    return {
      label:
        prefill.yesNo === 'yes'
          ? t('learnSteps.prefillYes')
          : t('learnSteps.prefillNo'),
      apply: () => {
        if (prefill.note !== undefined) {
          dispatch({ type: 'SET_LEARN_YES_NO_NOTE', value: prefill.note })
        }
        dispatch({ type: 'PICK_LEARN_YES_NO', yesNo: prefill.yesNo })
      },
    }
  }

  if (
    (recordPicker === 'learn-player-is-role-target' ||
      recordPicker === 'learn-player-is-role-role') &&
    prefill.kind === 'player-and-role'
  ) {
    const target = activePhasePlayers.find((p) => p.id === prefill.playerId)
    const role = roles.find((r) => r.id === prefill.roleId)
    if (!target || !role) return undefined
    return {
      label: t('learnSteps.prefillPlayerIsRole', {
        player: target.name,
        role: localizeRoleName(role, locale),
      }),
      apply: () => {
        if (recordPicker === 'learn-player-is-role-target') {
          dispatch({ type: 'PICK_LEARN_PLAYER_IS_ROLE_TARGET', target })
        }
        dispatch({ type: 'PICK_LEARN_PLAYER_IS_ROLE_ROLE', role })
      },
    }
  }

  if (recordPicker === 'learn-roles' && prefill.kind === 'roles' && prefill.roleIds.length > 0) {
    const sep = locale === 'en' ? ', ' : '、'
    const roleNames = prefill.roleIds
      .map((id) => {
        const found = roles.find((r) => r.id === id)
        return found ? localizeRoleName(found, locale) : undefined
      })
      .filter((name): name is string => Boolean(name))
    return {
      label:
        roleNames.length > 0
          ? t('learnSteps.prefillRoles', { roles: roleNames.join(sep) })
          : t('learnSteps.prefillRolesFallback'),
      apply: () => dispatch({ type: 'SET_LEARN_ROLE_IDS', roleIds: prefill.roleIds }),
    }
  }

  if (
    recordPicker === 'learn-players' &&
    prefill.kind === 'players' &&
    prefill.playerIds.length > 0
  ) {
    return {
      label: t('learnSteps.prefillPlayers', { count: prefill.playerIds.length }),
      apply: () =>
        dispatch({ type: 'SET_LEARN_PLAYER_IDS', playerIds: prefill.playerIds }),
    }
  }

  if (recordPicker === 'learn-alignment' && prefill.kind === 'alignment') {
    return {
      label:
        prefill.alignment === 'good'
          ? t('learnSteps.prefillGood')
          : t('learnSteps.prefillEvil'),
      apply: () => {
        if (prefill.targetPlayerId) {
          dispatch({
            type: 'SET_LEARN_ALIGNMENT_TARGET_ID',
            playerId: prefill.targetPlayerId,
          })
        }
        dispatch({ type: 'PICK_LEARN_ALIGNMENT', alignment: prefill.alignment })
      },
    }
  }

  return undefined
}

export function RecordLearnSteps({
  match,
  liveStatusSync,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
  learnNumberSuffixChips,
  pendingTruthHint,
  quickNotePresets,
  showQuickDigits = false,
}: Props) {
  const { locale, t } = useLocale('composer')
  const { pending, abilityChain, recordPicker } = state
  const isEditing = Boolean(state.session?.editingEventId)
  const { chainOmitActor, suggestedNumberSuffix } = abilityChain
  const learnOptions = getLearnOptions(locale)
  const truthPrefill = resolveTruthPrefillAction(
    recordPicker,
    pendingTruthHint,
    activePhasePlayers,
    match.script.roles,
    dispatch,
    locale,
    t,
  )
  const truthBanner = pendingTruthHint ? (
    <div className="mb-2.5">
      <TruthHelperBanner
        hint={pendingTruthHint}
        prefillLabel={truthPrefill?.label}
        onApplyPrefill={truthPrefill?.apply}
        compact
      />
    </div>
  ) : null

  if (recordPicker === 'learn') {
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {learnOptions.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            data-quick-pick-index={i < 9 ? i + 1 : undefined}
            onClick={() => dispatch({ type: 'PICK_LEARN_OPTION', option: opt })}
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
              target: 'player-from-learn',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('learnSteps.backToActions')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-number') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('learnSteps.numberLabel')}
          <input
            type="number"
            min={0}
            inputMode="numeric"
            className="mt-1 min-h-11 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
            value={pending.learnNumberValue}
            onChange={(e) =>
              dispatch({ type: 'SET_LEARN_NUMBER_VALUE', value: e.target.value })
            }
          />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() =>
                dispatch({ type: 'SET_LEARN_NUMBER_VALUE', value: String(n) })
              }
              className={`min-h-9 min-w-9 rounded-[2px] border px-2 text-sm touch-manipulation ${
                pending.learnNumberValue === String(n)
                  ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)]'
              }`}
            >
              {n}
            </button>
          ))}
        </div>
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          {t('learnSteps.suffixLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={1}
            portalZIndexClass="z-[70]"
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('learnSteps.numberPlaceholder')}
            aria-label={t('learnSteps.suffixLabel')}
            value={pending.learnNumberSuffix}
            onChange={(val) =>
              dispatch({ type: 'SET_LEARN_NUMBER_SUFFIX', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </label>
        <QuickPresetChips
          testId="learn-number-suffix-presets"
          presets={learnNumberSuffixChips}
          value={pending.learnNumberSuffix}
          suggested={quickNotePresets?.suggestedNumberSuffix ?? suggestedNumberSuffix}
          onSelect={(preset) =>
            dispatch({
              type: 'SET_LEARN_NUMBER_SUFFIX',
              value: preset,
              togglePreset: true,
            })
          }
        />
        <button
          type="button"
          disabled={!pending.learnNumberValue.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_LEARN_NUMBER', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.learnNumberValue.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_LEARN_NUMBER', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-number' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {chainOmitActor
              ? t('learnSteps.backPrevStep')
              : t('learnSteps.backToLearn')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-yes-no') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('learnSteps.yesNoNoteLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={1}
            portalZIndexClass="z-[70]"
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('learnSteps.yesNoNotePlaceholder')}
            aria-label={t('learnSteps.yesNoNoteLabel')}
            value={pending.learnYesNoNote}
            onChange={(val) =>
              dispatch({ type: 'SET_LEARN_YES_NO_NOTE', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </label>
        {quickNotePresets && (
          <QuickPresetChips
            testId="learn-yes-no-note-presets"
            presets={quickNotePresets.yesNo}
            value={pending.learnYesNoNote}
            suggested={quickNotePresets.yesNoSuggested}
            onSelect={(preset) =>
              dispatch({
                type: 'SET_LEARN_YES_NO_NOTE',
                value: pending.learnYesNoNote === preset ? '' : preset,
              })
            }
          />
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_LEARN_YES_NO', yesNo: 'yes' })
            }
            className="min-h-12 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--good)] touch-manipulation"
          >
            {t('learnSteps.learnYesBtn')}
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_LEARN_YES_NO', yesNo: 'no' })
            }
            className="min-h-12 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--evil)] touch-manipulation"
          >
            {t('learnSteps.learnNoBtn')}
          </button>
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-yes-no' })
          }
          className="mt-2 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          {chainOmitActor
            ? t('learnSteps.backPrevStep')
            : t('learnSteps.backToLearn')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-player-is-role-target') {
    return (
      <div className="flex flex-col gap-2">
        {pendingTruthHint ? (
          <TruthHelperBanner
            hint={pendingTruthHint}
            prefillLabel={truthPrefill?.label}
            onApplyPrefill={truthPrefill?.apply}
            compact
          />
        ) : null}
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) =>
            dispatch({ type: 'PICK_LEARN_PLAYER_IS_ROLE_TARGET', target: p })
          }
        />
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'learn-from-player-target',
            })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          {t('learnSteps.backToLearn')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-two-players-targets') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            {t('learnSteps.pickTwoTargets', {
              count: pending.learnPlayerIds.length,
            })}
          </span>
          {pending.learnPlayerIds.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'CLEAR_LEARN_PLAYERS' })}
              className="text-[var(--accent-soft)] touch-manipulation"
            >
              {t('learnSteps.clearSelection')}
            </button>
          )}
        </div>
        <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
          {sortedPlayers.map((p) => {
            const selected = pending.learnPlayerIds.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  dispatch({
                    type: 'TOGGLE_LEARN_TWO_PLAYERS_TARGET',
                    playerId: p.id,
                  })
                }
                className={`flex min-h-10 items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1.5 text-left text-xs touch-manipulation ${
                  selected
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                }`}
              >
                <span className="truncate">
                  {playerOptionLabel(match, p, locale)}
                </span>
                {selected && (
                  <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                    {t('learnSteps.selected')}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'learn-from-two-targets',
            })
          }
          className="mt-2.5 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          {t('learnSteps.backToLearn')}
        </button>
      </div>
    )
  }

  if (
    recordPicker === 'learn-player-is-role-role' ||
    recordPicker === 'learn-two-players-role'
  ) {
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {truthBanner}
          {match.script.roles.length > 0 ? (
            <>
              <label className="mb-2.5 block text-xs">
                <span className="sr-only">{t('learnSteps.searchRolesSr')}</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('learnSteps.searchRolesPlaceholder')}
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
                {groupedScriptRoles.map(([faction, list]) => (
                  <div key={faction}>
                    <p className="mb-1 text-xs text-[var(--ink-muted)]">
                      {getFactionLabel(faction as RoleDef['faction'], locale)}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((role) => (
                        <button
                          key={role.id}
                          type="button"
                          onClick={() =>
                            dispatch({
                              type:
                                recordPicker === 'learn-two-players-role'
                                  ? 'PICK_LEARN_TWO_PLAYERS_ROLE'
                                  : 'PICK_LEARN_PLAYER_IS_ROLE_ROLE',
                              role,
                            })
                          }
                          className="min-h-9 rounded-[2px] touch-manipulation"
                        >
                          <RoleChip role={role} />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {groupedScriptRoles.length === 0 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('learnSteps.noMatchRole', {
                      query: pending.roleChangeQuery.trim(),
                    })}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {t('learnSteps.emptyScriptRoles')}
            </p>
          )}
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'learn-from-role-picker',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {chainOmitActor
            ? t('learnSteps.backPrevStep')
            : t('learnSteps.backToPlayerList')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-players') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            {t('learnSteps.selectedPlayersCount', {
              count: pending.learnPlayerIds.length,
            })}
          </span>
          {pending.learnPlayerIds.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'CLEAR_LEARN_PLAYERS' })}
              className="text-[var(--accent-soft)] touch-manipulation"
            >
              {t('learnSteps.clearSelection')}
            </button>
          )}
        </div>
        <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
          {sortedPlayers.map((p) => {
            const selected = pending.learnPlayerIds.includes(p.id)
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  dispatch({ type: 'TOGGLE_LEARN_PLAYER', playerId: p.id })
                }
                className={`flex min-h-10 items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1.5 text-left text-xs touch-manipulation ${
                  selected
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                }`}
              >
                <span className="truncate">
                  {playerOptionLabel(match, p, locale)}
                </span>
                {selected && (
                  <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                    {t('learnSteps.selected')}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          {t('learnSteps.playersNoteLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={1}
            portalZIndexClass="z-[70]"
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('learnSteps.playersNotePlaceholder')}
            aria-label={t('learnSteps.playersNoteLabel')}
            value={pending.learnNoteText}
            onChange={(val) =>
              dispatch({ type: 'SET_LEARN_NOTE_TEXT', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </label>
        {quickNotePresets && (
          <QuickPresetChips
            testId="learn-players-note-presets"
            presets={quickNotePresets.learnPlayers}
            value={pending.learnNoteText}
            suggested={quickNotePresets.learnPlayersSuggested}
            onSelect={(preset) =>
              dispatch({
                type: 'SET_LEARN_NOTE_TEXT',
                value: pending.learnNoteText === preset ? '' : preset,
              })
            }
          />
        )}
        <button
          type="button"
          disabled={pending.learnPlayerIds.length === 0}
          onClick={() =>
            dispatch({ type: 'CONFIRM_LEARN_PLAYERS', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pending.learnPlayerIds.length === 0}
            onClick={() =>
              dispatch({ type: 'CONFIRM_LEARN_PLAYERS', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-players' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('learnSteps.backToLearn')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-roles') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        {match.script.roles.length > 0 ? (
          <>
            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
              <span>
                {t('learnSteps.selectedRolesCount', {
                  count: pending.learnRoleIds.length,
                })}
              </span>
              {pending.learnRoleIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'CLEAR_LEARN_ROLES' })}
                  className="text-[var(--accent-soft)] touch-manipulation"
                >
                  {t('learnSteps.clearSelection')}
                </button>
              )}
            </div>
            <label className="mb-2.5 block text-xs">
              <span className="sr-only">{t('learnSteps.searchRolesSr')}</span>
              <input
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder={t('learnSteps.searchRolesPlaceholder')}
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
            <div className="flex max-h-48 flex-col gap-2.5 overflow-y-auto pr-0.5">
              {groupedScriptRoles.map(([faction, list]) => (
                <div key={faction}>
                  <p className="mb-1 text-xs text-[var(--ink-muted)]">
                    {getFactionLabel(faction as RoleDef['faction'], locale)}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((role) => {
                      const selected = pending.learnRoleIds.includes(role.id)
                      return (
                        <button
                          key={role.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            dispatch({ type: 'TOGGLE_LEARN_ROLE', roleId: role.id })
                          }
                          className={`min-h-9 rounded-[2px] border px-0.5 py-0.5 touch-manipulation ${
                            selected
                              ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
                              : 'border-transparent'
                          }`}
                        >
                          <RoleChip role={role} />
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">
            {t('learnSteps.emptyScriptRoles')}
          </p>
        )}
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          {t('learnSteps.rolesNoteLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={1}
            portalZIndexClass="z-[70]"
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('learnSteps.rolesNotePlaceholder')}
            aria-label={t('learnSteps.rolesNoteLabel')}
            value={pending.learnNoteText}
            onChange={(val) =>
              dispatch({ type: 'SET_LEARN_NOTE_TEXT', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </label>
        {quickNotePresets && (
          <QuickPresetChips
            testId="learn-roles-note-presets"
            presets={quickNotePresets.learnRoles}
            value={pending.learnNoteText}
            suggested={quickNotePresets.learnRolesSuggested}
            onSelect={(preset) =>
              dispatch({
                type: 'SET_LEARN_NOTE_TEXT',
                value: pending.learnNoteText === preset ? '' : preset,
              })
            }
          />
        )}
        <button
          type="button"
          disabled={pending.learnRoleIds.length === 0}
          onClick={() =>
            dispatch({ type: 'CONFIRM_LEARN_ROLES', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pending.learnRoleIds.length === 0}
            onClick={() =>
              dispatch({ type: 'CONFIRM_LEARN_ROLES', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-roles' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {chainOmitActor
              ? t('learnSteps.backPrevStep')
              : t('learnSteps.backToLearn')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-alignment') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('learnSteps.alignmentTargetLabel')}
          <select
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            value={pending.learnAlignmentTargetId}
            onChange={(e) =>
              dispatch({
                type: 'SET_LEARN_ALIGNMENT_TARGET_ID',
                playerId: e.target.value,
              })
            }
          >
            <option value="">{t('learnSteps.noSpecificPlayer')}</option>
            {sortedPlayers.map((p) => (
              <option key={p.id} value={p.id}>
                {playerOptionLabel(match, p, locale)}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_LEARN_ALIGNMENT', alignment: 'good' })
            }
            className="min-h-12 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--good)] touch-manipulation"
          >
            {t('learnSteps.goodAlignment')}
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_LEARN_ALIGNMENT', alignment: 'evil' })
            }
            className="min-h-12 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--evil)] touch-manipulation"
          >
            {t('learnSteps.evilAlignment')}
          </button>
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-alignment' })
          }
          className="mt-2 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          {chainOmitActor
            ? t('learnSteps.backPrevStep')
            : t('learnSteps.backToLearn')}
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
      <label className="block text-xs text-[var(--ink-muted)]">
        {t('learnSteps.customLearnLabel')}
        <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
          {t('customAndImage.syntaxHint')}
        </span>
        <RoleMentionInput
          portalZIndexClass="z-[70]"
          className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
          rows={2}
          value={pending.customLearnText}
          onChange={(val) =>
            dispatch({ type: 'SET_CUSTOM_LEARN_TEXT', value: val })
          }
          roles={match.script.roles}
          players={activePhasePlayers}
          placeholder={t('learnSteps.customLearnPlaceholder')}
          aria-label={t('learnSteps.customLearnAria')}
        />
      </label>
      <button
        type="button"
        disabled={!pending.customLearnText.trim()}
        onClick={() =>
          dispatch({ type: 'CONFIRM_CUSTOM_LEARN', commitDirectly: true })
        }
        className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
      >
        {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!pending.customLearnText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_LEARN', commitDirectly: false })
          }
          className="btn-secondary min-h-10 px-2 py-2 text-xs"
        >
          {t('modal.addToDraftContinue')}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-custom' })
          }
          className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('learnSteps.backToLearn')}
        </button>
      </div>
    </div>
  )
}
