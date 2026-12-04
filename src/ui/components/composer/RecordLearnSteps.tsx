import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { FACTION_LABEL } from '../../lib/factionColor'
import { LEARN_OPTIONS } from '../../lib/playerRecordActions'
import {
  playerOptionLabel,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { RoleChip } from '../RoleChip'
import { RoleMentionInput } from '../RoleMentionInput'

interface Props {
  match: Match
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  learnNumberSuffixChips: readonly string[]
  hideInlinePlayerGrid?: boolean
}

export function RecordLearnSteps({
  match,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
  learnNumberSuffixChips,
  hideInlinePlayerGrid = false,
}: Props) {
  const { pending, abilityChain, recordPicker } = state
  const { chainOmitActor, suggestedNumberSuffix } = abilityChain

  if (recordPicker === 'learn') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {LEARN_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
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
            <span aria-hidden className="shrink-0 text-xs text-[var(--ink-muted)]">
              ›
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
          {[0, 1, 2, 3, 4, 5].map((n) => (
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
        <div className="mt-2 flex flex-wrap gap-1.5">
          {learnNumberSuffixChips.map((preset) => {
            const isSuggested = preset === suggestedNumberSuffix
            return (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'SET_LEARN_NUMBER_SUFFIX',
                    value: preset,
                    togglePreset: true,
                  })
                }
                className={`min-h-8 rounded-md border px-2 text-xs touch-manipulation ${
                  pending.learnNumberSuffix === preset
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                    : isSuggested
                      ? 'border-[var(--accent-soft)]/50 bg-[var(--bg-elevated)]/60 text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                }`}
              >
                {preset}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          disabled={!pending.learnNumberValue.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_LEARN_NUMBER', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.learnNumberValue.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_LEARN_NUMBER', commitDirectly: false })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-number' })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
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
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {hideInlinePlayerGrid ? (
          <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs leading-relaxed text-[var(--crystal-soft)]">
            请在左侧圆桌状态栏直接点选得知其角色的玩家…
          </p>
        ) : (
          sortedPlayers.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                dispatch({ type: 'PICK_LEARN_PLAYER_IS_ROLE_TARGET', target: p })
              }
              className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                i > 0 ? 'border-t border-[var(--line)]' : ''
              } bg-[var(--bg-deep)]/40`}
            >
              {playerOptionLabel(match, p)}
            </button>
          ))
        )}
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'learn-from-player-target',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回得知
        </button>
      </div>
    )
  }

  if (recordPicker === 'learn-two-players-targets') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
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
        {hideInlinePlayerGrid ? (
          <div className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-2.5 py-2 text-xs">
            {pending.learnPlayerIds.length === 0 ? (
              <span className="text-[var(--crystal-soft)]">
                请在左侧圆桌点选两名玩家…
              </span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {pending.learnPlayerIds.map((pid) => {
                  const p = sortedPlayers.find((item) => item.id === pid)
                  if (!p) return null
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'TOGGLE_LEARN_TWO_PLAYERS_TARGET',
                          playerId: pid,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded border border-[var(--accent-soft)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink)] touch-manipulation"
                    >
                      <span>{playerOptionLabel(match, p)}</span>
                      <span aria-hidden className="text-[var(--ink-muted)]">
                        ×
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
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
        )}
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
        {hideInlinePlayerGrid ? (
          <div className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-2.5 py-2 text-xs">
            {pending.learnPlayerIds.length === 0 ? (
              <span className="text-[var(--crystal-soft)]">
                请在左侧圆桌点选玩家…
              </span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {pending.learnPlayerIds.map((pid) => {
                  const p = sortedPlayers.find((item) => item.id === pid)
                  if (!p) return null
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() =>
                        dispatch({ type: 'TOGGLE_LEARN_PLAYER', playerId: pid })
                      }
                      className="inline-flex items-center gap-1 rounded border border-[var(--accent-soft)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink)] touch-manipulation"
                    >
                      <span>{playerOptionLabel(match, p)}</span>
                      <span aria-hidden className="text-[var(--ink-muted)]">
                        ×
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="grid max-h-52 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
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
        )}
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
        <button
          type="button"
          disabled={pending.learnPlayerIds.length === 0}
          onClick={() =>
            dispatch({ type: 'CONFIRM_LEARN_PLAYERS', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pending.learnPlayerIds.length === 0}
            onClick={() =>
              dispatch({ type: 'CONFIRM_LEARN_PLAYERS', commitDirectly: false })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-players' })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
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
        <button
          type="button"
          disabled={pending.learnRoleIds.length === 0}
          onClick={() =>
            dispatch({ type: 'CONFIRM_LEARN_ROLES', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pending.learnRoleIds.length === 0}
            onClick={() =>
              dispatch({ type: 'CONFIRM_LEARN_ROLES', commitDirectly: false })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-roles' })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            {chainOmitActor ? '返回上一步' : '返回得知'}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'learn-alignment') {
    const selectedAlignPlayer = pending.learnAlignmentTargetId
      ? sortedPlayers.find((p) => p.id === pending.learnAlignmentTargetId)
      : undefined
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {hideInlinePlayerGrid ? (
          <div className="text-xs text-[var(--ink-muted)]">
            <span>对应玩家（可选，可在左侧圆桌点选）：</span>
            {selectedAlignPlayer ? (
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'SET_LEARN_ALIGNMENT_TARGET_ID',
                    playerId: '',
                  })
                }
                className="mt-1 inline-flex items-center gap-1 rounded border border-[var(--accent-soft)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--ink)] touch-manipulation"
              >
                <span>{playerOptionLabel(match, selectedAlignPlayer)}</span>
                <span aria-hidden className="text-[var(--ink-muted)]">
                  ×
                </span>
              </button>
            ) : (
              <span className="text-[var(--crystal-soft)]">未指定</span>
            )}
          </div>
        ) : (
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
        )}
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
          返回得知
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
        className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
      >
        写入记录
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!pending.customLearnText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_LEARN', commitDirectly: false })
          }
          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
        >
          加入草稿继续编辑
        </button>
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'learn-from-custom' })
          }
          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          返回得知
        </button>
      </div>
    </div>
  )
}
