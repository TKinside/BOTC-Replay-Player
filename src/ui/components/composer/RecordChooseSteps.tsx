import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { ConditionEvaluation } from '@/lib/abilitySuggestions'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { FACTION_LABEL } from '../../lib/factionColor'
import { CHOOSE_OPTIONS } from '../../lib/playerRecordActions'
import {
  isChooseTargetEffectFollowUp,
  isChooseWizardFollowUp,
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
  inPlayRoleIds: ReadonlySet<string>
  chooseConditionEval: ConditionEvaluation | null
  hideInlinePlayerGrid?: boolean
}

export function RecordChooseSteps({
  match,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
  inPlayRoleIds,
  chooseConditionEval,
  hideInlinePlayerGrid = false,
}: Props) {
  const { pending, abilityChain, recordPicker } = state

  if (recordPicker === 'choose') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {CHOOSE_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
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
              target: 'player-from-choose',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'choose-players') {
    const { chooseFollowUp, chooseExpectedCount, chooseSyncTargetEffect } =
      abilityChain
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            已选 {pending.choosePlayerIds.length}
            {chooseExpectedCount !== null ? ` / ${chooseExpectedCount}` : ''}{' '}
            名玩家
            {isChooseWizardFollowUp(chooseFollowUp) &&
              !chooseFollowUp.condition &&
              chooseExpectedCount !== null &&
              !pending.chooseNoteText.trim() && (
                <span className="ml-1.5 text-[11px] text-[var(--accent-soft)]">
                  （选满后自动进入下一步）
                </span>
              )}
          </span>
          {pending.choosePlayerIds.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'CLEAR_CHOOSE_PLAYERS' })}
              className="text-[var(--accent-soft)] touch-manipulation"
            >
              清空已选
            </button>
          )}
        </div>
        {hideInlinePlayerGrid ? (
          <div className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-2.5 py-2 text-xs">
            {pending.choosePlayerIds.length === 0 ? (
              <span className="text-[var(--crystal-soft)]">
                请在左侧圆桌点选目标玩家…
              </span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {pending.choosePlayerIds.map((pid, idx) => {
                  const p = sortedPlayers.find((item) => item.id === pid)
                  if (!p) return null
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() =>
                        dispatch({ type: 'TOGGLE_CHOOSE_PLAYER', playerId: pid })
                      }
                      className="inline-flex items-center gap-1 rounded border border-[var(--accent-soft)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink)] touch-manipulation"
                    >
                      <span className="text-[10px] text-[var(--accent-soft)]">
                        #{idx + 1}
                      </span>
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
                  className={`flex min-h-10 items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs touch-manipulation transition ${
                    selected
                      ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium'
                      : 'border-[var(--line)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <span
                    className="truncate"
                    style={color ? { color } : undefined}
                  >
                    {playerOptionLabel(match, p)}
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
        )}
        {isChooseWizardFollowUp(chooseFollowUp) && chooseFollowUp.condition && (
          <div className="mt-3 rounded-md border border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70 px-2.5 py-2 text-xs text-[var(--ink-muted)]">
            <span className="font-medium text-[var(--accent-soft)]">
              条件生效 · {chooseFollowUp.condition.label}
            </span>
            <p className="mt-0.5 text-[11px] leading-relaxed">
              满足条件时点下方「下一步」补记得知结果，未满足时点「仅写入选择」即可。
            </p>
          </div>
        )}
        {isChooseTargetEffectFollowUp(chooseFollowUp) && (
          <div
            className={`mt-3 rounded-md border px-2.5 py-2 transition ${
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
                    ? '同步追加「自己死亡了」（触发条件时勾选）'
                    : chooseFollowUp.kind === 'target-poisoned'
                      ? '同步追加「所选玩家中毒了」'
                      : chooseFollowUp.kind === 'target-drunk'
                        ? '同步追加「所选玩家醉酒了」'
                        : chooseFollowUp.kind === 'target-revived'
                          ? '同步追加「所选玩家复活了」（未复活时可取消）'
                          : '同步追加「所选玩家死亡了」（未击杀时可取消）'}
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
                  ? `已命中条件 · ${chooseConditionEval.reason}`
                  : chooseConditionEval.status === 'unmet'
                    ? `未满足条件 · ${chooseConditionEval.reason}`
                    : `条件判定 · ${chooseConditionEval.reason}`}
              </p>
            )}
          </div>
        )}
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          补充说明（可选，如「保护」「毒害」「查验」）
          <input
            type="text"
            className="mt-1 min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder="留空则直接记为「选择了…」"
            value={pending.chooseNoteText}
            onChange={(e) =>
              dispatch({ type: 'SET_CHOOSE_NOTE_TEXT', value: e.target.value })
            }
          />
        </label>
        {isChooseWizardFollowUp(chooseFollowUp) ? (
          <>
            <button
              type="button"
              disabled={pending.choosePlayerIds.length === 0}
              onClick={() => dispatch({ type: 'ADVANCE_CHOOSE_FOLLOW_UP' })}
              className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
            >
              {chooseFollowUp.kind === 'learn-yes-no'
                ? '下一步：得知「是/否」'
                : chooseFollowUp.kind === 'learn-number'
                  ? '下一步：得知数字'
                  : chooseFollowUp.kind === 'learn-role-of-chosen'
                    ? '下一步：选择得知的角色'
                    : '下一步：选择得知的角色（可多选）'}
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
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
              >
                仅写入选择
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'NAVIGATE_BACK',
                    target: 'choose-from-players',
                  })
                }
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
              >
                返回动作选择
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
              className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
            >
              写入记录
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
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
              >
                加入草稿继续编辑
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'NAVIGATE_BACK',
                    target: 'choose-from-players',
                  })
                }
                className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
              >
                返回选择
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  if (recordPicker === 'choose-player-role-target') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {hideInlinePlayerGrid ? (
          <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs leading-relaxed text-[var(--crystal-soft)]">
            请在左侧圆桌状态栏直接点选目标玩家…
          </p>
        ) : (
          sortedPlayers.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                dispatch({ type: 'PICK_CHOOSE_PLAYER_ROLE_TARGET', target: p })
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
              target: 'choose-from-role-or-target',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回选择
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
      <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {((recordPicker === 'choose-role' &&
            (chooseRoleGainAbility || chooseRoleInPlayFollowUp)) ||
            (recordPicker === 'choose-player-role-role' &&
              choosePlayerRoleFollowUp)) && (
            <div className="mb-2.5 rounded-md border border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70 px-2.5 py-2 text-xs text-[var(--accent-soft)]">
              <p>
                {recordPicker === 'choose-role'
                  ? chooseRoleGainAbility &&
                    chooseRoleInPlayFollowUp === 'holder-drunk'
                    ? '点选角色后将自动追加获得能力；若该角色当前在场，同步追加对应玩家醉酒'
                    : chooseRoleGainAbility
                      ? '点选角色后，将自动追加「获得了该角色的能力」'
                      : chooseRoleInPlayFollowUp === 'holder-poison-and-death'
                        ? '条件生效：仅当所选角色在场时，自动追加对应玩家中毒并死亡'
                        : '条件生效：仅当所选角色在场时，自动追加对应玩家醉酒'
                  : choosePlayerRoleFollowUp === 'actor-died-on-wrong-guess'
                    ? '条件生效：若所选角色与目标当前角色不一致，将自动追加自己死亡'
                    : choosePlayerRoleFollowUp === 'target-role-change'
                      ? choosePlayerRoleCondition?.kind === 'role-not-in-play'
                        ? '条件生效：仅当所选角色「不在场」时，自动追加角色变化并同步圆桌'
                        : '点选角色后，将自动追加「所选玩家现在是该角色」并同步圆桌'
                      : '点选角色后，将自动追加「所选玩家疯狂了：自己是该角色」'}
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
                  <span>
                    按圆桌状态自动判定条件并追加效果（受干扰时可取消勾选）
                  </span>
                </label>
              )}
            </div>
          )}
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
                        {FACTION_LABEL[faction as RoleDef['faction']] ?? faction}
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
                              className="inline-flex min-h-9 items-center gap-1 rounded-md touch-manipulation"
                            >
                              <RoleChip role={role} />
                              {isInPlay && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] ring-1 ring-[var(--line)]">
                                  在场
                                </span>
                              )}
                              {isTargetActual && (
                                <span className="rounded bg-[var(--good)]/15 px-1 py-0.5 text-[10px] leading-none text-[var(--good)] ring-1 ring-[var(--good)]/45">
                                  当前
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
              target: 'choose-from-role-or-target',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {recordPicker === 'choose-player-role-role'
            ? '返回玩家列表'
            : '返回选择'}
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
      <label className="block text-xs text-[var(--ink-muted)]">
        选择内容（自动拼接在「选择了」后，支持 @角色、&amp;玩家，划选文字可上色）
        <RoleMentionInput
          className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
          rows={2}
          value={pending.customChooseText}
          onChange={(val) =>
            dispatch({ type: 'SET_CUSTOM_CHOOSE_TEXT', value: val })
          }
          roles={match.script.roles}
          players={activePhasePlayers}
          placeholder="例如：发动自身能力并指定…"
          aria-label="自定义选择内容"
        />
      </label>
      <button
        type="button"
        disabled={!pending.customChooseText.trim()}
        onClick={() =>
          dispatch({ type: 'CONFIRM_CUSTOM_CHOOSE', commitDirectly: true })
        }
        className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
      >
        写入记录
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!pending.customChooseText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_CHOOSE', commitDirectly: false })
          }
          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
        >
          加入草稿继续编辑
        </button>
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'choose-from-custom' })
          }
          className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
        >
          返回选择
        </button>
      </div>
    </div>
  )
}
