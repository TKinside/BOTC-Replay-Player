import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { AbilitySuggestionReport } from '@/lib/abilitySuggestions'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import {
  normalizeCustomAlignmentLabel,
} from '@/lib/customTextCompose'
import {
  previewCustomAlignmentColor,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'
import { FACTION_LABEL } from '../../lib/factionColor'
import {
  GLOBAL_RECORD_ACTIONS,
  GROUP_ENTITY_OPTIONS,
} from '../../lib/groupRecordActions'
import {
  ALIGNMENT_CHANGE_OPTIONS,
  DEATH_REVIVE_CATEGORIES,
  MADNESS_OPTIONS,
  NOMINATE_EXECUTE_OPTIONS,
  PLAYER_RECORD_ACTIONS,
  PlayerActionIcon,
  ROLE_CHANGE_OPTIONS,
  STATUS_ANOMALY_GROUPS,
} from '../../lib/playerRecordActions'
import {
  playerLogLabel,
  playerOptionLabel,
  toneClass,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { ImageAttachmentPicker } from '../ImageAttachmentPicker'
import { RoleChip } from '../RoleChip'
import { RoleIcon } from '../RoleIcon'
import { RoleMentionInput } from '../RoleMentionInput'

interface Props {
  match: Match
  timeline: PlayerTimeline
  liveStatusSync: PlayerStatusSyncResult
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  cognitiveOverrideRoles: readonly RoleDef[]
  pendingPlayer: EffectivePlayer | undefined
  pendingPlayerEffectiveRole: RoleDef | undefined
  pendingAbilityReport: AbilitySuggestionReport
  onSelectDraftImages: (files: FileList | null) => void
  hideInlinePlayerGrid?: boolean
}

export function RecordPlayerSteps({
  match,
  timeline,
  liveStatusSync,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
  cognitiveOverrideRoles,
  pendingPlayer,
  pendingPlayerEffectiveRole,
  pendingAbilityReport,
  onSelectDraftImages,
  hideInlinePlayerGrid = false,
}: Props) {
  const { pending, recordPicker } = state
  const pendingDeathReviveCategory = pending.pendingDeathReviveCategoryId
    ? DEATH_REVIVE_CATEGORIES.find(
        (c) => c.id === pending.pendingDeathReviveCategoryId,
      )
    : undefined
  const pendingRoleChangeRole = pending.pendingRoleChangeRoleId
    ? match.script.roles.find((r) => r.id === pending.pendingRoleChangeRoleId)
    : undefined
  const pendingRoleChangeOverrideRole =
    pending.pendingRoleChangeOverrideEnabled &&
    pending.pendingRoleChangeOverrideRoleId
      ? match.script.roles.find(
          (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
        )
      : undefined

  if (recordPicker === 'nominate-execute') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {NOMINATE_EXECUTE_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_NOMINATE_EXECUTE_OPTION', option: opt })
            }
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
            dispatch({ type: 'NAVIGATE_BACK', target: 'nominate-execute' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'nominate-target') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {hideInlinePlayerGrid ? (
          <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs leading-relaxed text-[var(--crystal-soft)]">
            请在左侧圆桌状态栏直接点选被提名玩家…
          </p>
        ) : (
          sortedPlayers.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                dispatch({ type: 'PICK_NOMINATE_TARGET', target: p })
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
            dispatch({ type: 'NAVIGATE_BACK', target: 'nominate-execute' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回提名/处决
        </button>
      </div>
    )
  }

  if (recordPicker === 'nominate-votes') {
    const targetPlayer = pending.pendingNominateTargetId
      ? activePhasePlayers.find((p) => p.id === pending.pendingNominateTargetId)
      : undefined
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {pendingPlayer ? playerLogLabel(match, pendingPlayer) : '行动者'}
          提名了
          {pending.pendingNominateOptionId === 'nominate-storyteller'
            ? '说书人'
            : pending.pendingNominateTargetId
              ? targetPlayer
                ? playerLogLabel(match, targetPlayer)
                : '玩家'
              : '玩家'}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          票数
          <input
            type="number"
            min={0}
            inputMode="numeric"
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            value={pending.nominateVoteCount}
            onChange={(e) =>
              dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: e.target.value })
            }
          />
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() =>
                dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: String(n) })
              }
              className={`min-h-9 min-w-9 rounded-md border px-2 text-sm touch-manipulation ${
                pending.nominateVoteCount === String(n)
                  ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)]'
              }`}
            >
              {n}
            </button>
          ))}
        </div>

        <div className="mt-3 rounded-md border border-[var(--line)] bg-[var(--bg-panel)]/70 p-2.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink)] select-none">
            <input
              type="checkbox"
              checked={pending.recordNominateVoters}
              onChange={(e) =>
                dispatch({
                  type: 'SET_RECORD_NOMINATE_VOTERS',
                  checked: e.target.checked,
                })
              }
              className="size-4 accent-[var(--accent)]"
            />
            <span>记录投票玩家</span>
            <span className="font-normal text-[var(--ink-muted)]">
              （可选，同步展示在记录中）
            </span>
          </label>

          {pending.recordNominateVoters && (
            <div className="mt-2.5 border-t border-[var(--line)] pt-2.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                <span>已勾选 {pending.nominateVoterIds.length} 人</span>
                <div className="flex items-center gap-2">
                  {pending.nominateVoteCount !==
                    String(pending.nominateVoterIds.length) && (
                    <button
                      type="button"
                      onClick={() =>
                        dispatch({ type: 'SYNC_NOMINATE_VOTE_COUNT_TO_VOTERS' })
                      }
                      className="text-[var(--accent-soft)] underline-offset-2 hover:underline touch-manipulation"
                    >
                      同步票数为 {pending.nominateVoterIds.length}
                    </button>
                  )}
                  {pending.nominateVoterIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'CLEAR_NOMINATE_VOTERS' })}
                      className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
                    >
                      清空
                    </button>
                  )}
                </div>
              </div>
              {hideInlinePlayerGrid ? (
                <div className="rounded-md border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-2.5 py-2 text-xs">
                  {pending.nominateVoterIds.length === 0 ? (
                    <span className="text-[var(--crystal-soft)]">
                      请在左侧圆桌点选投票玩家…
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {pending.nominateVoterIds.map((pid) => {
                        const p = sortedPlayers.find((item) => item.id === pid)
                        if (!p) return null
                        return (
                          <button
                            key={pid}
                            type="button"
                            onClick={() =>
                              dispatch({
                                type: 'TOGGLE_NOMINATE_VOTER',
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
              ) : sortedPlayers.length > 0 ? (
                <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                  {sortedPlayers.map((p) => {
                    const checked = pending.nominateVoterIds.includes(p.id)
                    const role = match.script.roles.find(
                      (r) => r.id === p.roleId,
                    )
                    const color = resolvePlayerMentionColor(
                      role,
                      p.alignment,
                      p.alignmentColor,
                    )
                    return (
                      <label
                        key={p.id}
                        className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-xs select-none transition ${
                          checked
                            ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
                            : 'border-[var(--line)] bg-[var(--bg-deep)]/50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            dispatch({
                              type: 'TOGGLE_NOMINATE_VOTER',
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
                      </label>
                    )
                  })}
                </div>
              ) : (
                <p className="text-xs text-[var(--ink-muted)]">当前圆桌尚无玩家</p>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'CONFIRM_NOMINATE_VOTES', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'CONFIRM_NOMINATE_VOTES', commitDirectly: false })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'nominate-votes-back',
              })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            {pending.pendingNominateOptionId === 'nominate-storyteller'
              ? '返回提名/处决'
              : '返回玩家列表'}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'status-anomaly') {
    return (
      <div className="flex flex-col gap-2.5">
        {STATUS_ANOMALY_GROUPS.map((group) => {
          const activeCustomStatuses =
            group.id === 'recover' && pendingPlayer
              ? (liveStatusSync.byPlayerId.get(pendingPlayer.id)
                  ?.customStatuses ?? [])
              : []
          return (
            <div key={group.id}>
              <p className="mb-1 px-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                {group.label}
              </p>
              <div className="overflow-hidden rounded-md border border-[var(--line)]">
                {group.options.map((opt, i) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'PICK_STATUS_ANOMALY_OPTION',
                        option: opt,
                      })
                    }
                    className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
                      i > 0 ? 'border-t border-[var(--line)]' : ''
                    } bg-[var(--bg-deep)]/40 hover:bg-[var(--bg-elevated)]/70`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block">{opt.label}</span>
                      {opt.hint && (
                        <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
                          {opt.hint}
                        </span>
                      )}
                    </span>
                    {(opt.opensMadnessMenu || opt.needsCustomText) && (
                      <span
                        aria-hidden
                        className="shrink-0 text-sm text-[var(--ink-muted)]"
                      >
                        ›
                      </span>
                    )}
                  </button>
                ))}
                {activeCustomStatuses.map((customLabel) => (
                  <button
                    key={`release-${customLabel}`}
                    type="button"
                    onClick={() => {
                      if (!pendingPlayer) return
                      dispatch({
                        type: 'RELEASE_CUSTOM_STATUS',
                        playerId: pendingPlayer.id,
                        customLabel,
                      })
                    }}
                    className="flex min-h-12 w-full items-center border-t border-[var(--line)] bg-[var(--crystal)]/[0.08] px-3 py-2.5 text-left text-sm text-[var(--crystal-soft)] touch-manipulation"
                  >
                    解除「{customLabel}」状态
                  </button>
                ))}
              </div>
            </div>
          )
        })}
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'player-from-status' })
          }
          className="flex min-h-11 w-full items-center justify-center rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'status-anomaly-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {pendingPlayer ? playerLogLabel(match, pendingPlayer) : '玩家'}…
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          自定义状态
          <input
            type="text"
            autoFocus
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder="例如：被迷住了"
            value={pending.customStatusText}
            onChange={(e) =>
              dispatch({ type: 'SET_CUSTOM_STATUS_TEXT', value: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                dispatch({ type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: true })
              }
            }}
          />
        </label>
        <button
          type="button"
          disabled={!pending.customStatusText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customStatusText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: false })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'status-from-custom' })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            返回状态异常
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'death-revive') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {DEATH_REVIVE_CATEGORIES.map((category, i) => (
          <button
            key={category.id}
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_DEATH_REVIVE_CATEGORY', category })
            }
            className={`flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40`}
          >
            {category.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-death-revive',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'death-revive-option' && pendingDeathReviveCategory) {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {pendingDeathReviveCategory.options.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_DEATH_REVIVE_OPTION', option: opt })
            }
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
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'death-revive-from-option',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回死亡/不会死亡/复活
        </button>
      </div>
    )
  }

  if (recordPicker === 'death-revive-target') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {hideInlinePlayerGrid ? (
          <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs leading-relaxed text-[var(--crystal-soft)]">
            请在左侧圆桌状态栏直接点选相关玩家…
          </p>
        ) : (
          sortedPlayers.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                dispatch({ type: 'PICK_DEATH_REVIVE_TARGET', target: p })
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
              target: 'death-revive-from-target',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {pendingDeathReviveCategory
            ? `返回${pendingDeathReviveCategory.label}`
            : '返回上一级'}
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {ROLE_CHANGE_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_ROLE_CHANGE_OPTION', option: opt })
            }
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
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-role-change',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change-role') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {match.script.roles.length > 0 ? (
            <>
              <div className="mb-3 rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 select-none">
                  <input
                    type="checkbox"
                    checked={pending.pendingRoleChangeOverrideEnabled}
                    onChange={(e) =>
                      dispatch({
                        type: 'TOGGLE_ROLE_CHANGE_OVERRIDE',
                        checked: e.target.checked,
                      })
                    }
                    className="size-4 shrink-0 accent-[#6d3b9e]"
                  />
                  <span className="text-xs font-medium text-[var(--ink)]">
                    是认知覆盖
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    自动匹配含「你以为」的角色
                  </span>
                </label>

                {pending.pendingRoleChangeOverrideEnabled && (
                  <div className="mt-2.5 flex flex-col gap-2.5 border-t border-[var(--line)] pt-2.5">
                    <div className="flex items-center gap-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 px-2.5 py-1.5">
                      <div className="shrink-0 pr-0.5 pb-0.5">
                        <RoleIcon
                          role={pendingRoleChangeRole}
                          badgeRole={pendingRoleChangeOverrideRole}
                          size={38}
                        />
                      </div>
                      <div className="min-w-0 flex-1 text-[11px] leading-relaxed">
                        <div className="truncate text-[var(--ink)]">
                          <span className="text-[var(--ink-muted)]">
                            认知覆盖（实际角色）：
                          </span>
                          <span className="font-semibold">
                            {pendingRoleChangeOverrideRole?.name ?? '请在下方选择'}
                          </span>
                        </div>
                        <div className="truncate text-[var(--ink)]">
                          <span className="text-[var(--ink-muted)]">
                            认知角色（以为自己是）：
                          </span>
                          <span className="font-medium">
                            {pendingRoleChangeRole?.name ?? '请在下方列表选择'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <section aria-label="日志角色变化认知覆盖角色">
                      <p className="mb-1 text-[11px] text-[var(--ink-muted)]">
                        选择认知覆盖类角色（共 {cognitiveOverrideRoles.length}{' '}
                        个）
                      </p>
                      {cognitiveOverrideRoles.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {cognitiveOverrideRoles.map((role) => {
                            const active =
                              pending.pendingRoleChangeOverrideRoleId === role.id
                            return (
                              <button
                                key={role.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  dispatch({
                                    type: 'PICK_ROLE_CHANGE_OVERRIDE_ROLE',
                                    role,
                                  })
                                }
                                className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2 py-1 text-xs touch-manipulation transition ${
                                  active
                                    ? 'border-[#6D3F8C]/70 bg-[#6D3F8C]/10 font-medium text-[var(--ink)]'
                                    : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[#6D3F8C]/50'
                                }`}
                              >
                                <RoleIcon
                                  role={role}
                                  discVariant="override"
                                  size={20}
                                />
                                <span>{role.name}</span>
                              </button>
                            )
                          })}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[var(--ink-muted)]">
                          当前脚本 JSON 中未检测到能力包含「你以为」的角色
                        </p>
                      )}
                    </section>
                  </div>
                )}
              </div>

              {pending.pendingRoleChangeOverrideEnabled && (
                <p className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
                  选择认知角色（以为自己是）
                </p>
              )}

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
                            dispatch({ type: 'PICK_ROLE_CHANGE_ROLE', role })
                          }
                          className={`min-h-9 rounded-md touch-manipulation ${
                            pending.pendingRoleChangeOverrideEnabled &&
                            pending.pendingRoleChangeRoleId === role.id
                              ? 'ring-2 ring-[var(--accent)]'
                              : ''
                          }`}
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
              target: 'role-change-from-role',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回角色/阵营发生变化
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change-alignment') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {ALIGNMENT_CHANGE_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              dispatch({ type: 'PICK_ALIGNMENT_OPTION', option: opt })
            }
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
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'role-change-from-alignment',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {pending.pendingRoleChangeOptionId === 'role-and-alignment'
            ? '返回角色列表'
            : '返回角色/阵营发生变化'}
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change-alignment-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {pendingPlayer ? playerLogLabel(match, pendingPlayer) : '玩家'}
          现在是
          {pendingRoleChangeRole
            ? pendingRoleChangeOverrideRole
              ? `…的${pendingRoleChangeOverrideRole.name}（以为自己是${pendingRoleChangeRole.name}）`
              : `…的${pendingRoleChangeRole.name}`
            : '…'}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          自定义阵营（末尾自动补全「阵营」）
          <input
            type="text"
            autoFocus
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder="例如：中立（自动记为中立阵营）"
            value={pending.customAlignmentText}
            onChange={(e) =>
              dispatch({
                type: 'SET_CUSTOM_ALIGNMENT_TEXT',
                value: e.target.value,
              })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                dispatch({
                  type: 'CONFIRM_CUSTOM_ALIGNMENT',
                  commitDirectly: true,
                })
              }
            }}
          />
        </label>
        {pending.customAlignmentText.trim() && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <span>将记为</span>
            <span
              className="inline-flex items-center gap-1 font-medium"
              style={{
                color: previewCustomAlignmentColor(
                  pending.customAlignmentText,
                  timeline.customAlignmentColors,
                ),
              }}
            >
              <span
                aria-hidden
                className="inline-block size-2.5 rounded-full"
                style={{
                  backgroundColor: previewCustomAlignmentColor(
                    pending.customAlignmentText,
                    timeline.customAlignmentColors,
                  ),
                }}
              />
              {normalizeCustomAlignmentLabel(pending.customAlignmentText)}
            </span>
          </p>
        )}
        <button
          type="button"
          disabled={!pending.customAlignmentText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_ALIGNMENT', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customAlignmentText.trim()}
            onClick={() =>
              dispatch({
                type: 'CONFIRM_CUSTOM_ALIGNMENT',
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
                target: 'role-change-alignment-from-custom',
              })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            返回阵营选择
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'claim-role-picker') {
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
                            dispatch({ type: 'PICK_CLAIM_ROLE', role })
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
              当前脚本没有角色 — 可在「圆桌」导入脚本 JSON，或点下方自定义声称内容
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => dispatch({ type: 'OPEN_CLAIM_CUSTOM' })}
          className="flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation border-t border-[var(--line)] bg-[var(--bg-deep)]/40"
        >
          自定义声称内容…
        </button>
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-claim-picker',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'claim-role-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {pendingPlayer ? playerLogLabel(match, pendingPlayer) : '玩家'}
          声称自己是…
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          自定义声称内容
          <input
            type="text"
            autoFocus
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder="例如：外来者、双身份（洗衣妇/共情者）"
            value={pending.customClaimText}
            onChange={(e) =>
              dispatch({ type: 'SET_CUSTOM_CLAIM_TEXT', value: e.target.value })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                dispatch({ type: 'CONFIRM_CUSTOM_CLAIM', commitDirectly: true })
              }
            }}
          />
        </label>
        <button
          type="button"
          disabled={!pending.customClaimText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_CLAIM', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customClaimText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_CLAIM', commitDirectly: false })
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
                target: 'claim-picker-from-custom',
              })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            返回角色列表
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'gain-ability-picker') {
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
                            dispatch({ type: 'PICK_GAIN_ABILITY_ROLE', role })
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
              当前脚本没有角色 — 可在「圆桌」导入脚本 JSON，或点下方自定义能力
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => dispatch({ type: 'OPEN_GAIN_ABILITY_CUSTOM' })}
          className="flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation border-t border-[var(--line)] bg-[var(--bg-deep)]/40"
        >
          自定义能力…
        </button>
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-gain-ability',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回动作选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'gain-ability-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {pendingPlayer ? playerLogLabel(match, pendingPlayer) : '玩家'}
          获得了…
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          获得的能力（未写「能力」时自动补全「的能力」）
          <input
            type="text"
            autoFocus
            className="mt-1 min-h-11 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder="例如：杀手（自动记为获得了杀手的能力）"
            value={pending.customAbilityText}
            onChange={(e) =>
              dispatch({
                type: 'SET_CUSTOM_ABILITY_TEXT',
                value: e.target.value,
              })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                dispatch({ type: 'CONFIRM_CUSTOM_ABILITY', commitDirectly: true })
              }
            }}
          />
        </label>
        <button
          type="button"
          disabled={!pending.customAbilityText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_ABILITY', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customAbilityText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_ABILITY', commitDirectly: false })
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
                target: 'gain-ability-from-custom',
              })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            返回角色列表
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'mad') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {MADNESS_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => dispatch({ type: 'PICK_MADNESS_OPTION', option: opt })}
            className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40 hover:bg-[var(--bg-elevated)]/70`}
          >
            <span>{opt.label}</span>
            {(opt.needsRole || opt.needsTargetPlayer || opt.needsCustomText) && (
              <span aria-hidden className="text-sm text-[var(--ink-muted)]">
                ›
              </span>
            )}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'status-from-mad' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回状态异常
        </button>
      </div>
    )
  }

  if (recordPicker === 'mad-role') {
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
                            dispatch({ type: 'PICK_MADNESS_ROLE', role })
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
              当前脚本没有角色 — 可在「圆桌」导入脚本 JSON，或返回选择自定义疯狂内容
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-substep' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回疯狂选项
        </button>
      </div>
    )
  }

  if (recordPicker === 'mad-target') {
    return (
      <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {hideInlinePlayerGrid ? (
          <p className="bg-[var(--bg-deep)]/40 px-3 py-3 text-xs leading-relaxed text-[var(--crystal-soft)]">
            请在左侧圆桌状态栏直接点选相关玩家…
          </p>
        ) : (
          sortedPlayers.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => dispatch({ type: 'PICK_MADNESS_TARGET', target: p })}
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
            dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-substep' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回疯狂选项
        </button>
      </div>
    )
  }

  if (recordPicker === 'mad-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {pendingPlayer ? playerLogLabel(match, pendingPlayer) : '玩家'}
          疯狂了：…
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          自定义疯狂内容
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
          </span>
          <RoleMentionInput
            className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={2}
            value={pending.customMadText}
            onChange={(val) =>
              dispatch({ type: 'SET_CUSTOM_MAD_TEXT', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
            placeholder="例如：自己是@洗衣妇、或 &某玩家 是邪恶的"
            aria-label="自定义疯狂内容"
          />
        </label>
        <button
          type="button"
          disabled={!pending.customMadText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_MAD', commitDirectly: true })
          }
          className="mt-3 min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customMadText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_MAD', commitDirectly: false })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation disabled:opacity-50"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-custom' })
            }
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            返回疯狂选项
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'ready') {
    return (
      <div className="flex flex-col gap-2.5">
        {state.editingRawText && (
          <label className="block text-xs text-[var(--ink-muted)]">
            补充或修改记录原文
            <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
              （输入 @ 引用角色，&amp; 引用玩家，划选文字可上色）
            </span>
            <RoleMentionInput
              autoFocus
              className="mt-1 w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
              rows={3}
              value={state.text}
              onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
              roles={match.script.roles}
              players={activePhasePlayers}
              placeholder="输入或修改记录内容… 可用 @角色、&玩家"
              aria-label="记录原文"
            />
          </label>
        )}
        <ImageAttachmentPicker
          compact
          images={state.draftImages}
          uploading={state.uploadingImages}
          error={state.imageUploadError}
          onSelectFiles={onSelectDraftImages}
          onRemove={(id) => dispatch({ type: 'REMOVE_DRAFT_IMAGE', id })}
        />
        <button
          type="button"
          disabled={
            (!state.text.trim() && state.draftImages.length === 0) ||
            state.uploadingImages
          }
          onClick={() => dispatch({ type: 'COMMIT_RECORD' })}
          className="min-h-11 w-full rounded-md bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white touch-manipulation disabled:opacity-50"
        >
          写入记录
        </button>
        <div
          className={`grid gap-2 ${
            state.recordStepHistory.length > 0 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {state.recordStepHistory.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'UNDO_STEP' })}
              className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--ink)] touch-manipulation"
            >
              返回上一级
            </button>
          )}
          <button
            type="button"
            onClick={() => dispatch({ type: 'TOGGLE_EDITING_RAW_TEXT' })}
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--ink)] touch-manipulation"
          >
            {state.editingRawText ? '收起编辑' : '编辑原文'}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TO_HOME', clearDraft: false })}
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--ink)] touch-manipulation"
          >
            继续追加
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TO_HOME', clearDraft: true })}
            className="min-h-10 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs text-[var(--ink-muted)] touch-manipulation"
          >
            清空重选
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'player') {
    const suggestions = pendingAbilityReport.suggestions
    return (
      <div className="flex flex-col gap-2.5">
        {suggestions.length > 0 && (
          <section
            aria-label="能力快捷推荐"
            className="overflow-hidden rounded-md border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/70"
          >
            <div className="border-b border-[var(--line)]/80 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--accent-soft)]">
                  能力快捷推荐
                  {pendingPlayerEffectiveRole?.name
                    ? ` · ${pendingPlayerEffectiveRole.name}`
                    : ''}
                </span>
                <span className="truncate text-[11px] text-[var(--ink-muted)]">
                  {pendingAbilityReport.wikiEntry &&
                  pendingAbilityReport.wikiEntry.categories.length > 0
                    ? `百科词条 · ${pendingAbilityReport.wikiEntry.categories.slice(0, 3).join(' / ')}`
                    : '自动匹配能力关键词'}
                </span>
              </div>
              {pendingAbilityReport.abilityText && (
                <p
                  className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]"
                  title={pendingAbilityReport.abilityText}
                >
                  {pendingAbilityReport.abilityText}
                </p>
              )}
            </div>
            <div>
              {suggestions.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    dispatch({ type: 'APPLY_ABILITY_SUGGESTION', suggestion: s })
                  }
                  className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
                    idx > 0 ? 'border-t border-[var(--line)]/70' : ''
                  }`}
                >
                  <PlayerActionIcon
                    id={s.icon}
                    className="size-4 shrink-0 text-[var(--accent-soft)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[var(--ink)]">
                      {s.label}
                    </span>
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      {s.hint}
                    </span>
                  </span>
                  {s.badge && (
                    <span className="shrink-0 rounded border border-[var(--accent-soft)]/40 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--accent-soft)]">
                      {s.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </section>
        )}
        {suggestions.length > 0 && (
          <p className="px-0.5 text-[11px] text-[var(--ink-muted)]">全部动作</p>
        )}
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
          {state.session?.entryPlayerId ? (
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'SWITCH_TO_ROOT_PICKER',
                  clearEntryPlayer: true,
                })
              }
              className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
            >
              切换为群体 / 全局记录
            </button>
          ) : (
            <button
              type="button"
              onClick={() => dispatch({ type: 'SWITCH_TO_ROOT_PICKER' })}
              className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
            >
              返回对象选择
            </button>
          )}
        </div>
        {state.text.trim() && (
          <button
            type="button"
            onClick={() => dispatch({ type: 'ENTER_READY', openEditor: false })}
            className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
          >
            返回当前草稿
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
          说书人 / 群体记录
        </p>
        <div className="grid grid-cols-2 gap-2">
          {GROUP_ENTITY_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() =>
                dispatch({ type: 'OPEN_GROUP_PICKER', groupId: opt.id })
              }
              className={`min-h-11 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-sm touch-manipulation ${toneClass(opt.tone)}`}
            >
              {opt.label}
              {opt.hint && (
                <span className="mt-0.5 block text-[10px] font-normal text-[var(--ink-muted)]">
                  {opt.hint}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs text-[var(--ink-muted)]">全局功能</p>
        <div className="overflow-hidden rounded-md border border-[var(--line)]">
          {GLOBAL_RECORD_ACTIONS.map((action, i) => (
            <button
              key={action.id}
              type="button"
              onClick={() => dispatch({ type: 'PICK_GLOBAL_ACTION', action })}
              className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left touch-manipulation ${
                i > 0 ? 'border-t border-[var(--line)]' : ''
              } bg-[var(--bg-deep)]/40`}
            >
              <span className="min-w-0">
                <span className="block text-sm text-[var(--ink)]">
                  {action.label}
                </span>
                <span className="block text-[11px] text-[var(--ink-muted)]">
                  {action.hint}
                </span>
              </span>
              <span
                aria-hidden
                className="shrink-0 text-xs text-[var(--ink-muted)]"
              >
                ›
              </span>
            </button>
          ))}
        </div>
      </div>

      {state.text.trim() && (
        <button
          type="button"
          onClick={() => dispatch({ type: 'ENTER_READY', openEditor: false })}
          className="min-h-10 w-full rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          返回当前草稿
        </button>
      )}
    </div>
  )
}
