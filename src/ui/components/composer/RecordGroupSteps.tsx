import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import {
  previewCustomAlignmentColor,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'
import { normalizeCustomAlignmentLabel } from '@/lib/customTextCompose'
import { FACTION_LABEL } from '../../lib/factionColor'
import { FIELD_STATS_REPORT_OPTIONS } from '../../lib/fieldStatsReport'
import {
  ANNOUNCE_WINNER_OPTIONS,
  getGroupEntity,
  GROUP_SUB_ACTIONS,
  isPlayerGroupId,
} from '../../lib/groupRecordActions'
import {
  PLAYER_RECORD_ACTIONS,
  PlayerActionIcon,
} from '../../lib/playerRecordActions'
import {
  findActiveGroupSubAction,
  memberTokensForGroup,
  playerOptionLabel,
  toneClass,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { EventLogText } from '../EventLogText'
import { RoleChip } from '../RoleChip'

interface Props {
  match: Match
  timeline: PlayerTimeline
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
}

export function RecordGroupSteps({
  match,
  timeline,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
}: Props) {
  const { pending, recordPicker } = state
  const pendingGroup = pending.pendingGroupId
    ? getGroupEntity(pending.pendingGroupId)
    : undefined
  const pendingGroupParentAction =
    pending.pendingGroupId && pending.pendingGroupParentActionId
      ? GROUP_SUB_ACTIONS[pending.pendingGroupId]?.find(
          (a) => a.id === pending.pendingGroupParentActionId,
        )
      : undefined
  const pendingGroupAction = findActiveGroupSubAction(
    pending.pendingGroupId,
    pending.pendingGroupActionId,
  )

  if (recordPicker === 'group-menu' && pendingGroup) {
    const showMembersHeader = isPlayerGroupId(pendingGroup.id)
    const groupSpecificActions = showMembersHeader
      ? (GROUP_SUB_ACTIONS[pendingGroup.id] ?? []).filter(
          (a) => a.kind !== 'custom-composer',
        )
      : (GROUP_SUB_ACTIONS[pendingGroup.id] ?? [])

    return (
      <div className="flex flex-col gap-2.5">
        <div className="overflow-hidden rounded-md border border-[var(--line)]">
          {showMembersHeader && (
            <div className="border-b border-[var(--line)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-xs text-[var(--ink-muted)]">
              <span>包含玩家：</span>
              {(() => {
                const tokens = memberTokensForGroup(
                  match,
                  activePhasePlayers,
                  pendingGroup.id,
                )
                if (tokens.length === 0) {
                  return <span>暂无符合条件玩家</span>
                }
                return (
                  <EventLogText
                    text={tokens.join('、')}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                  />
                )
              })()}
            </div>
          )}
          {groupSpecificActions.map((opt, i) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: opt })}
              className={`flex min-h-12 w-full items-center justify-between px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                i > 0 ? 'border-t border-[var(--line)]' : ''
              } bg-[var(--bg-deep)]/40`}
            >
              <span>{opt.label}</span>
              {opt.kind === 'sub-menu' && (
                <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                  ›
                </span>
              )}
            </button>
          ))}
        </div>

        {showMembersHeader && (
          <div>
            <p className="mb-1 px-0.5 text-[11px] text-[var(--ink-muted)]">
              通用记录（同步群体成员状态）
            </p>
            <div className="overflow-hidden rounded-md border border-[var(--line)]">
              {PLAYER_RECORD_ACTIONS.map((opt, i) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    dispatch({ type: 'PICK_PLAYER_ACTION', action: opt })
                  }
                  className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                    i > 0 ? 'border-t border-[var(--line)]' : ''
                  } bg-[var(--bg-deep)]/40`}
                >
                  <PlayerActionIcon
                    id={opt.id}
                    className="size-4 shrink-0 text-[var(--ink-muted)]"
                  />
                  <span className="min-w-0 flex-1">{opt.label}</span>
                  <span className="shrink-0 text-xs text-[var(--ink-muted)]">
                    {opt.tag}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => dispatch({ type: 'SWITCH_TO_ROOT_PICKER' })}
          className="flex min-h-11 w-full items-center justify-center rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回对象选择
        </button>
      </div>
    )
  }

  if (
    recordPicker === 'group-submenu' &&
    pendingGroup &&
    pendingGroupParentAction?.children
  ) {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {pendingGroupParentAction.children.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: opt })}
            className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40`}
          >
            {opt.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'group-menu-from-submenu' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回{pendingGroup.label}
        </button>
      </div>
    )
  }

  if (recordPicker === 'group-player-target' && pendingGroup) {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {sortedPlayers.length > 0 ? (
          sortedPlayers.map((p, i) => {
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
                onClick={() =>
                  dispatch({ type: 'PICK_GROUP_TARGET_PLAYER', player: p })
                }
                className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                  i > 0 ? 'border-t border-[var(--line)]' : ''
                } bg-[var(--bg-deep)]/40`}
                style={color ? { color } : undefined}
              >
                {playerOptionLabel(match, p)}
              </button>
            )
          })
        ) : (
          <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs text-[var(--ink-muted)]">
            当前圆桌尚无玩家，请先在「圆桌」添加玩家
          </p>
        )}
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'group-from-player-target',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回{pendingGroupParentAction?.label ?? pendingGroup.label}
        </button>
      </div>
    )
  }

  if (recordPicker === 'group-role-picker' && pendingGroup) {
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
                            dispatch({ type: 'PICK_GROUP_ROLE', role })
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
            dispatch({ type: 'NAVIGATE_BACK', target: 'group-from-role-picker' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {pendingGroupAction?.kind === 'pick-player-then-role'
            ? '返回玩家列表'
            : `返回${pendingGroupParentAction?.label ?? pendingGroup.label}`}
        </button>
      </div>
    )
  }

  if (
    recordPicker === 'group-multi-role-picker' &&
    pendingGroup &&
    pendingGroupAction
  ) {
    const maxRoles = pendingGroupAction.maxRoles ?? 3
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {match.script.roles.length > 0 ? (
            <>
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>
                  已选 {pending.pendingGroupRoleIds.length} / {maxRoles} 个角色
                </span>
                {pending.pendingGroupRoleIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'CLEAR_GROUP_MULTI_ROLES' })}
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
              <div className="flex max-h-52 flex-col gap-2.5 overflow-y-auto pr-0.5">
                {groupedScriptRoles.map(([faction, list]) => (
                  <div key={faction}>
                    <p className="mb-1 text-xs text-[var(--ink-muted)]">
                      {FACTION_LABEL[faction as RoleDef['faction']] ?? faction}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((role) => {
                        const selected = pending.pendingGroupRoleIds.includes(
                          role.id,
                        )
                        const limitReached =
                          !selected &&
                          pending.pendingGroupRoleIds.length >= maxRoles
                        return (
                          <button
                            key={role.id}
                            type="button"
                            disabled={limitReached}
                            aria-pressed={selected}
                            onClick={() =>
                              dispatch({
                                type: 'TOGGLE_GROUP_MULTI_ROLE',
                                roleId: role.id,
                                maxRoles,
                              })
                            }
                            className={`min-h-9 rounded-md border px-0.5 py-0.5 touch-manipulation disabled:opacity-45 ${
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
          <button
            type="button"
            disabled={pending.pendingGroupRoleIds.length === 0}
            onClick={() =>
              dispatch({
                type: 'CONFIRM_GROUP_MULTI_ROLES',
                commitDirectly: true,
              })
            }
            className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
          >
            写入记录
          </button>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={pending.pendingGroupRoleIds.length === 0}
              onClick={() =>
                dispatch({
                  type: 'CONFIRM_GROUP_MULTI_ROLES',
                  commitDirectly: false,
                })
              }
              className="btn-secondary min-h-10 px-2 py-2 text-xs"
            >
              加入草稿继续编辑
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'NAVIGATE_BACK',
                  target: 'group-from-multi-role',
                })
              }
              className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
            >
              返回{pendingGroup.label}
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (recordPicker === 'global-announce-winner') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {ANNOUNCE_WINNER_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_ANNOUNCE_WINNER', option: opt })
            }
            className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40 ${toneClass(opt.tone)}`}
          >
            {opt.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'root-from-global' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回对象选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'global-announce-winner-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <label className="block text-xs text-[var(--ink-muted)]">
          自定义获胜阵营（末尾自动补全「阵营」）
          <input
            type="text"
            autoFocus
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder="例如：中立（自动记为中立阵营获胜）"
            value={pending.customWinnerText}
            onChange={(e) =>
              dispatch({ type: 'SET_CUSTOM_WINNER_TEXT', value: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                dispatch({
                  type: 'CONFIRM_CUSTOM_WINNER',
                  commitDirectly: true,
                })
              }
            }}
          />
        </label>
        {pending.customWinnerText.trim() && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <span>将记为</span>
            <span
              className="inline-flex items-center gap-1 font-medium"
              style={{
                color: previewCustomAlignmentColor(
                  pending.customWinnerText,
                  timeline.customAlignmentColors,
                ),
              }}
            >
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-full"
                style={{
                  backgroundColor: previewCustomAlignmentColor(
                    pending.customWinnerText,
                    timeline.customAlignmentColors,
                  ),
                }}
              />
              {normalizeCustomAlignmentLabel(pending.customWinnerText)}获胜
            </span>
          </p>
        )}
        <button
          type="button"
          disabled={!pending.customWinnerText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_WINNER', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customWinnerText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_WINNER', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'announce-winner' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回宣布胜负
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'global-field-stats-today-votes') {
    const autoSet = new Set(pending.todayVotesAutoIds)
    const selectedSet = new Set(pending.todayVotesSelectedIds)
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            自动统计 {pending.todayVotesAutoIds.length} 人 · 已勾选{' '}
            {pending.todayVotesSelectedIds.length} 人
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => dispatch({ type: 'RESET_TODAY_VOTES_TO_AUTO' })}
              className="text-[var(--accent-soft)] underline-offset-2 hover:underline touch-manipulation"
            >
              恢复自动统计
            </button>
            {sortedPlayers.length > 0 && (
              <button
                type="button"
                onClick={() => dispatch({ type: 'SELECT_ALL_TODAY_VOTES' })}
                className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
              >
                全选
              </button>
            )}
            {pending.todayVotesSelectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => dispatch({ type: 'CLEAR_TODAY_VOTES' })}
                className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
              >
                清空
              </button>
            )}
          </div>
        </div>

        {sortedPlayers.length > 0 ? (
          <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
            {sortedPlayers.map((p) => {
              const checked = selectedSet.has(p.id)
              const isAuto = autoSet.has(p.id)
              const role = match.script.roles.find((r) => r.id === p.roleId)
              const color = resolvePlayerMentionColor(
                role,
                p.alignment,
                p.alignmentColor,
              )
              return (
                <label
                  key={p.id}
                  className={`flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs select-none transition ${
                    checked
                      ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--line)] bg-[var(--bg-panel)]/50'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        dispatch({
                          type: 'TOGGLE_TODAY_VOTE_PLAYER',
                          playerId: p.id,
                        })
                      }
                      className="size-3.5 shrink-0 accent-[var(--accent)]"
                    />
                    <span
                      className="truncate"
                      style={color ? { color } : undefined}
                    >
                      {playerOptionLabel(match, p)}
                    </span>
                  </span>
                  {isAuto && (
                    <span className="shrink-0 text-[10px] font-medium text-[var(--brass)]">
                      已记录
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        ) : (
          <p className="py-2 text-xs text-[var(--ink-muted)]">
            当前圆桌尚无玩家，请先在「圆桌」添加玩家
          </p>
        )}

        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'CONFIRM_TODAY_VOTES', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'CONFIRM_TODAY_VOTES', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'field-stats-from-today-votes',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回信息统计报告
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-md border border-[var(--line)]">
      {FIELD_STATS_REPORT_OPTIONS.map((opt, i) => (
        <button
          key={opt.id}
          type="button"
          onClick={() =>
            dispatch({ type: 'PICK_FIELD_STATS_REPORT', optionId: opt.id })
          }
          className={`flex min-h-12 w-full items-center justify-between px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
            i > 0 ? 'border-t border-[var(--line)]' : ''
          } bg-[var(--bg-deep)]/40`}
        >
          <span>{opt.label}</span>
          {opt.id === 'today-votes' && (
            <span aria-hidden className="text-xs text-[var(--ink-muted)]">
              ›
            </span>
          )}
        </button>
      ))}
      <button
        type="button"
        onClick={() =>
          dispatch({ type: 'NAVIGATE_BACK', target: 'root-from-global' })
        }
        className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
      >
        返回对象选择
      </button>
    </div>
  )
}
