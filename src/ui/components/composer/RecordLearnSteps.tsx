import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import type { ComposerQuickNotePresets } from '../../hooks/useRecordComposer'
import { FACTION_LABEL } from '../../lib/factionColor'
import { LEARN_OPTIONS } from '../../lib/playerRecordActions'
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
): { label: string; apply: () => void } | undefined {
  const prefill = hint?.prefill
  if (!prefill) return undefined

  if (recordPicker === 'learn-number' && prefill.kind === 'number') {
    return {
      label: prefill.suffix
        ? `一键填入 ${prefill.value}${prefill.suffix}`
        : `一键填入 ${prefill.value}`,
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
      label: `一键记为「${prefill.yesNo === 'yes' ? '是' : '否'}」`,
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
      label: `一键填入 ${target.name} 为「${role.name}」`,
      apply: () => {
        if (recordPicker === 'learn-player-is-role-target') {
          dispatch({ type: 'PICK_LEARN_PLAYER_IS_ROLE_TARGET', target })
        }
        dispatch({ type: 'PICK_LEARN_PLAYER_IS_ROLE_ROLE', role })
      },
    }
  }

  if (recordPicker === 'learn-roles' && prefill.kind === 'roles' && prefill.roleIds.length > 0) {
    const roleNames = prefill.roleIds
      .map((id) => roles.find((r) => r.id === id)?.name)
      .filter((name): name is string => Boolean(name))
    return {
      label: roleNames.length > 0 ? `一键填入 ${roleNames.join('、')}` : '一键填入建议角色',
      apply: () => dispatch({ type: 'SET_LEARN_ROLE_IDS', roleIds: prefill.roleIds }),
    }
  }

  if (
    recordPicker === 'learn-players' &&
    prefill.kind === 'players' &&
    prefill.playerIds.length > 0
  ) {
    return {
      label: `一键选中 ${prefill.playerIds.length} 名玩家`,
      apply: () =>
        dispatch({ type: 'SET_LEARN_PLAYER_IDS', playerIds: prefill.playerIds }),
    }
  }

  if (recordPicker === 'learn-alignment' && prefill.kind === 'alignment') {
    return {
      label: `一键记为「${prefill.alignment === 'good' ? '善良' : '邪恶'}阵营」`,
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
  const { pending, abilityChain, recordPicker } = state
  const isEditing = Boolean(state.session?.editingEventId)
  const { chainOmitActor, suggestedNumberSuffix } = abilityChain
  const truthPrefill = resolveTruthPrefillAction(
    recordPicker,
    pendingTruthHint,
    activePhasePlayers,
    match.script.roles,
    dispatch,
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
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {LEARN_OPTIONS.map((opt, i) => (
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
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-learn',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-number') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <label className="block text-xs text-[var(--ink-muted)]">
          数字
          <input
            type="number"
            min={0}
            inputMode="numeric"
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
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
              className={`min-h-9 min-w-9 rounded-md border px-2 text-sm touch-manipulation ${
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
          单位 / 说明（可选）
          <input
            type="text"
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder="留空则直接记为「得知了一个数字：0」"
            value={pending.learnNumberSuffix}
            onChange={(e) =>
              dispatch({ type: 'SET_LEARN_NUMBER_SUFFIX', value: e.target.value })
            }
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
          {isEditing ? '保存修改' : '写入记录'}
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
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-number' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {chainOmitActor ? '返回上一步' : '返回得知'}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-yes-no') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <label className="block text-xs text-[var(--ink-muted)]">
          补充说明（可选，如「其中有恶魔」「今天有玩家死亡」）
          <input
            type="text"
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder="留空则直接记为「得知了：「是」/「否」」"
            value={pending.learnYesNoNote}
            onChange={(e) =>
              dispatch({ type: 'SET_LEARN_YES_NO_NOTE', value: e.target.value })
            }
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
            className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--good)] touch-manipulation"
          >
            得知「是」
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_LEARN_YES_NO', yesNo: 'no' })
            }
            className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--evil)] touch-manipulation"
          >
            得知「否」
          </button>
        </div>
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-yes-no' })
          }
          className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          {chainOmitActor ? '返回上一步' : '返回得知'}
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
          返回得知
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-two-players-targets') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>点选两名玩家（{pending.learnPlayerIds.length} / 2）</span>
          {pending.learnPlayerIds.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'CLEAR_LEARN_PLAYERS' })}
              className="text-[var(--accent-soft)] touch-manipulation"
            >
              清空已选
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
                className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation ${
                  selected
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                }`}
              >
                <span className="truncate">{playerOptionLabel(match, p)}</span>
                {selected && (
                  <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                    已选
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'learn-from-two-targets',
            })
          }
          className="mt-2.5 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          返回得知
        </button>
      </div>
    )
  }

  if (
    recordPicker === 'learn-player-is-role-role' ||
    recordPicker === 'learn-two-players-role'
  ) {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {truthBanner}
          {match.script.roles.length > 0 ? (
            <>
              <label className="mb-2.5 block text-xs">
                <span className="sr-only">搜索剧本角色</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="搜索角色名…"
                  value={pending.roleChangeQuery}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_ROLE_CHANGE_QUERY',
                      query: e.target.value,
                    })
                  }
                  className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                />
              </label>
              <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                {groupedScriptRoles.map(([faction, list]) => (
                  <div key={faction}>
                    <p className="mb-1 text-xs text-[var(--ink-muted)]">
                      {FACTION_LABEL[faction as RoleDef['faction']] ?? faction}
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
                          className="min-h-9 rounded-md touch-manipulation"
                        >
                          <RoleChip role={role} />
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {groupedScriptRoles.length === 0 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    没有匹配「{pending.roleChangeQuery.trim()}」的角色
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'learn-from-role-picker',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {chainOmitActor ? '返回上一步' : '返回玩家列表'}
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-players') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>已选 {pending.learnPlayerIds.length} 名玩家</span>
          {pending.learnPlayerIds.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'CLEAR_LEARN_PLAYERS' })}
              className="text-[var(--accent-soft)] touch-manipulation"
            >
              清空已选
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
                className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation ${
                  selected
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)]'
                }`}
              >
                <span className="truncate">{playerOptionLabel(match, p)}</span>
                {selected && (
                  <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                    已选
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          补充说明（可选，如「在场」「为红罗刹」）
          <input
            type="text"
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder="留空则直接记为「得知了：…」"
            value={pending.learnNoteText}
            onChange={(e) =>
              dispatch({ type: 'SET_LEARN_NOTE_TEXT', value: e.target.value })
            }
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
          {isEditing ? '保存修改' : '写入记录'}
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
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-players' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回得知
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-roles') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        {match.script.roles.length > 0 ? (
          <>
            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
              <span>已选 {pending.learnRoleIds.length} 个角色</span>
              {pending.learnRoleIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'CLEAR_LEARN_ROLES' })}
                  className="text-[var(--accent-soft)] touch-manipulation"
                >
                  清空已选
                </button>
              )}
            </div>
            <label className="mb-2.5 block text-xs">
              <span className="sr-only">搜索剧本角色</span>
              <input
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="搜索角色名…"
                value={pending.roleChangeQuery}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_ROLE_CHANGE_QUERY',
                    query: e.target.value,
                  })
                }
                className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
              />
            </label>
            <div className="flex max-h-48 flex-col gap-2.5 overflow-y-auto pr-0.5">
              {groupedScriptRoles.map(([faction, list]) => (
                <div key={faction}>
                  <p className="mb-1 text-xs text-[var(--ink-muted)]">
                    {FACTION_LABEL[faction as RoleDef['faction']] ?? faction}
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
                          className={`min-h-9 rounded-md border px-0.5 py-0.5 touch-manipulation ${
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
            当前脚本没有角色 — 请先在「圆桌」导入脚本 JSON
          </p>
        )}
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          补充说明（可选，如「不在场」「为恶魔伪装」）
          <input
            type="text"
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder="留空则直接记为「得知了：…」"
            value={pending.learnNoteText}
            onChange={(e) =>
              dispatch({ type: 'SET_LEARN_NOTE_TEXT', value: e.target.value })
            }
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
          {isEditing ? '保存修改' : '写入记录'}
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
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-roles' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {chainOmitActor ? '返回上一步' : '返回得知'}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-alignment') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {truthBanner}
        <label className="block text-xs text-[var(--ink-muted)]">
          对应玩家（可选，留空则记为「得知了：善良/邪恶阵营」）
          <select
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            value={pending.learnAlignmentTargetId}
            onChange={(e) =>
              dispatch({
                type: 'SET_LEARN_ALIGNMENT_TARGET_ID',
                playerId: e.target.value,
              })
            }
          >
            <option value="">（不指定玩家）</option>
            {sortedPlayers.map((p) => (
              <option key={p.id} value={p.id}>
                {playerOptionLabel(match, p)}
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
            className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--good)] touch-manipulation"
          >
            善良阵营
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_LEARN_ALIGNMENT', alignment: 'evil' })
            }
            className="min-h-12 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm font-medium text-[var(--evil)] touch-manipulation"
          >
            邪恶阵营
          </button>
        </div>
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-alignment' })
          }
          className="mt-2 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          {chainOmitActor ? '返回上一步' : '返回得知'}
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
      <label className="block text-xs text-[var(--ink-muted)]">
        得知内容（自动拼接在「得知了：」后，支持 @角色、&amp;玩家，划选文字可上色）
        <RoleMentionInput
          className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
          rows={2}
          value={pending.customLearnText}
          onChange={(val) =>
            dispatch({ type: 'SET_CUSTOM_LEARN_TEXT', value: val })
          }
          roles={match.script.roles}
          players={activePhasePlayers}
          placeholder="例如：场上没有外来者…"
          aria-label="自定义得知内容"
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
        {isEditing ? '保存修改' : '写入记录'}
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
          加入草稿继续编辑
        </button>
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-custom' })
          }
          className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
        >
          返回得知
        </button>
      </div>
    </div>
  )
}
