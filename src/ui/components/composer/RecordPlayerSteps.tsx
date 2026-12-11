import { useState, type Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type {
  AbilitySuggestion,
  AbilitySuggestionReport,
} from '@/lib/abilitySuggestions'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { WikiReminderClearAt } from '@/lib/wikiRoleIndex'
import {
  defaultAlignmentForFaction,
  normalizeCustomAlignmentLabel,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import {
  previewCustomAlignmentColor,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'
import type { ClaimedAbilityContext } from '../../hooks/useRecordComposer'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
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
  type ActiveActorSubject,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import type { MultiPlayerTogetherMode, NominateVoterRecordMode } from '../../lib/recordFlowHistory'
import { EventLogText } from '../EventLogText'
import { AlertTriangleIcon, DisclosureChevronIcon } from '../DraftingIcons'
import { ImageAttachmentPicker } from '../ImageAttachmentPicker'
import { RoleChip } from '../RoleChip'
import { RoleIcon } from '../RoleIcon'
import { RoleMentionInput } from '../RoleMentionInput'
import { CausePlayerBanner } from './CausePlayerBanner'
import { CompactSeatGrid } from './CompactSeatGrid'
import { TruthHelperBanner } from './TruthHelperBanner'

const CLEAR_AT_LABEL: Record<WikiReminderClearAt, string> = {
  dawn: '黎明清空',
  dusk: '黄昏清空',
  never: '永不清空',
  unknown: '按规则清空',
}

function SuggestionActionRow({
  suggestion,
  hasBorder,
  showRelevanceReason,
  onSelect,
}: {
  suggestion: AbilitySuggestion
  hasBorder: boolean
  showRelevanceReason: boolean
  onSelect: (s: AbilitySuggestion) => void
}) {
  return (
    <button
      type="button"
      data-testid={
        suggestion.sourceRoleName
          ? `gained-ability-suggestion-${suggestion.sourceRoleName}`
          : undefined
      }
      onClick={() => onSelect(suggestion)}
      className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
        hasBorder ? 'border-t border-[var(--line)]/70' : ''
      }`}
    >
      <PlayerActionIcon
        id={suggestion.icon}
        className="size-4 shrink-0 text-[var(--accent-soft)]"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--ink)]">
          {suggestion.sourceRoleName && (
            <span className="mr-1 font-medium text-[var(--accent-soft)]">
              【{suggestion.sourceRoleName}】
            </span>
          )}
          {suggestion.label}
        </span>
        <span className="block text-[11px] text-[var(--ink-muted)]">
          {suggestion.hint}
        </span>
      </span>
      {showRelevanceReason && suggestion.relevanceReason && (
        <span className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)]/50 px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
          {suggestion.relevanceReason}
        </span>
      )}
      {suggestion.badge && (
        <span className="shrink-0 rounded border border-[var(--accent-soft)]/40 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--accent-soft)]">
          {suggestion.badge}
        </span>
      )}
    </button>
  )
}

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
  activeSubject: ActiveActorSubject | null
  pendingPlayer: EffectivePlayer | undefined
  pendingPlayerEffectiveRole: RoleDef | undefined
  pendingAbilityReport: AbilitySuggestionReport
  pendingTruthHint: AbilityTruthHint | null
  claimedAbilityContext: ClaimedAbilityContext | null
  showQuickDigits?: boolean
  onRememberNominateVoterMode?: (mode: NominateVoterRecordMode) => void
  onSelectDraftImages: (files: FileList | null) => void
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
  activeSubject,
  pendingPlayer,
  pendingPlayerEffectiveRole,
  pendingAbilityReport,
  pendingTruthHint,
  claimedAbilityContext,
  showQuickDigits = false,
  onRememberNominateVoterMode,
  onSelectDraftImages,
}: Props) {
  const motionOn = useMotionEnabled()
  const { pending, recordPicker } = state
  const isEditing = Boolean(state.session?.editingEventId)
  const actorHeading = activeSubject?.displayLabel ?? '玩家'
  const showCauseBanner = !pending.claimActionMode
  const [expandedWikiKey, setExpandedWikiKey] = useState<string | null>(null)
  const [expandedSecondaryKey, setExpandedSecondaryKey] = useState<string | null>(null)
  const activeRoleScopeKey = `${pendingPlayer?.id ?? ''}:${pendingPlayerEffectiveRole?.id ?? ''}`
  const isWikiExpanded = expandedWikiKey === activeRoleScopeKey
  const isSecondaryExpanded = expandedSecondaryKey === activeRoleScopeKey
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

  if (recordPicker === 'multi-player-select') {
    const pickedCount = pending.pendingMultiPlayerIds.length
    const isAlive = (pid: string) => !liveStatusSync.byPlayerId.get(pid)?.dead
    const effectiveAlignment = (p: EffectivePlayer) => {
      if (p.alignment === 'good' || p.alignment === 'evil') return p.alignment
      if (p.alignment) return undefined
      const trueRoleId = p.cognitiveOverrideRoleId ?? p.roleId
      const role = trueRoleId
        ? match.script.roles.find((r) => r.id === trueRoleId)
        : undefined
      return defaultAlignmentForFaction(role?.faction)
    }

    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>已勾选 {pickedCount} 名玩家</span>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'SET_MULTI_PLAYER_IDS',
                  playerIds: sortedPlayers.map((p) => p.id),
                })
              }
              className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink)] hover:border-[var(--accent-soft)]"
            >
              全选
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'SET_MULTI_PLAYER_IDS',
                  playerIds: sortedPlayers
                    .filter((p) => isAlive(p.id))
                    .map((p) => p.id),
                })
              }
              className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink)] hover:border-[var(--accent-soft)]"
            >
              存活
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'SET_MULTI_PLAYER_IDS',
                  playerIds: sortedPlayers
                    .filter((p) => effectiveAlignment(p) === 'good')
                    .map((p) => p.id),
                })
              }
              className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--good)] hover:border-[var(--accent-soft)]"
            >
              善良
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'SET_MULTI_PLAYER_IDS',
                  playerIds: sortedPlayers
                    .filter((p) => effectiveAlignment(p) === 'evil')
                    .map((p) => p.id),
                })
              }
              className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--evil)] hover:border-[var(--accent-soft)]"
            >
              邪恶
            </button>
            {pickedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'SET_MULTI_PLAYER_IDS', playerIds: [] })
                }
                className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                清空
              </button>
            )}
          </div>
        </div>

        {sortedPlayers.length > 0 ? (
          <div className="grid max-h-60 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
            {sortedPlayers.map((p) => {
              const checked = pending.pendingMultiPlayerIds.includes(p.id)
              const dead = !isAlive(p.id)
              const role = match.script.roles.find((r) => r.id === p.roleId)
              const color = resolvePlayerMentionColor(
                role,
                p.alignment,
                p.alignmentColor,
              )
              return (
                <label
                  key={p.id}
                  className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs select-none transition ${
                    checked
                      ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium'
                      : 'border-[var(--line)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      dispatch({ type: 'TOGGLE_MULTI_PLAYER', playerId: p.id })
                    }
                    className="size-3.5 shrink-0 accent-[var(--accent)]"
                  />
                  <span
                    className="min-w-0 flex-1 truncate"
                    style={color ? { color } : undefined}
                  >
                    {playerOptionLabel(match, p)}
                  </span>
                  {dead && (
                    <span className="shrink-0 rounded bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] text-[var(--ink-muted)]">
                      死亡
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">
            当前圆桌尚无玩家，请先在「圆桌」添加玩家
          </p>
        )}

        <button
          type="button"
          disabled={pickedCount === 0}
          onClick={() => dispatch({ type: 'CONFIRM_MULTI_PLAYERS' })}
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {pickedCount === 1
            ? '下一步：进入单人动作（已选 1 人）'
            : `下一步：选择共同动作（已选 ${pickedCount} 人）`}
        </button>
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'root-from-multi-select',
            })
          }
          className="btn-secondary mt-2 min-h-10 w-full px-3 py-2 text-xs text-[var(--ink-muted)]"
        >
          返回对象选择
        </button>
      </div>
    )
  }

  if (recordPicker === 'nominate-execute') {
    return (
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
            note="仅适用于「被处决」"
          />
        )}
        <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {NOMINATE_EXECUTE_OPTIONS.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            data-quick-pick-index={i < 9 ? i + 1 : undefined}
            onClick={() =>
              dispatch({ type: 'PICK_NOMINATE_EXECUTE_OPTION', option: opt })
            }
            className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40`}
          >
            <span>{opt.label}</span>
            {showQuickDigits && i < 9 && (
              <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                {i + 1}
              </kbd>
            )}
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
      </div>
    )
  }

  if (recordPicker === 'nominate-target') {
    return (
      <div className="flex flex-col gap-2">
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) => dispatch({ type: 'PICK_NOMINATE_TARGET', target: p })}
        />
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'nominate-execute' })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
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
          {actorHeading}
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
          <div className="mt-1 flex items-center gap-1.5">
            <button
              type="button"
              aria-label="减少1票"
              onClick={() => {
                const cur = Number.parseInt(pending.nominateVoteCount, 10)
                const next = (Number.isFinite(cur) ? cur : 0) - 1
                dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: String(next) })
              }}
              className="btn-secondary min-h-11 min-w-11 shrink-0 px-2.5 text-base font-medium tabular-nums"
            >
              −
            </button>
            <input
              type="number"
              className="min-h-11 min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-center text-base text-[var(--ink)] tabular-nums sm:text-sm"
              value={pending.nominateVoteCount}
              onChange={(e) =>
                dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: e.target.value })
              }
            />
            <button
              type="button"
              aria-label="增加1票"
              onClick={() => {
                const cur = Number.parseInt(pending.nominateVoteCount, 10)
                const next = (Number.isFinite(cur) ? cur : 0) + 1
                dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: String(next) })
              }}
              className="btn-secondary min-h-11 min-w-11 shrink-0 px-2.5 text-base font-medium tabular-nums"
            >
              +
            </button>
          </div>
        </label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {[-2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() =>
                dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: String(n) })
              }
              className={`min-h-9 min-w-9 rounded-md border px-2 text-sm tabular-nums touch-manipulation ${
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
          <p className="mb-2 text-xs font-medium text-[var(--ink)]">
            投票玩家记录方式
          </p>
          <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="投票玩家记录方式">
            {(
              [
                ['none', '不记录具体投票玩家（仅记录票数）'],
                ['show', '记录投票玩家（同步展示在记录中）'],
                ['stats-only', '记录投票玩家（不展示在记录中，仅作统计）'],
              ] as const
            ).map(([mode, label]) => {
              const active = pending.nominateVoterMode === mode
              return (
                <label
                  key={mode}
                  className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs select-none transition ${
                    active
                      ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--bg-deep)]/40 text-[var(--ink-muted)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="nominate-voter-mode"
                    checked={active}
                    onChange={() => {
                      dispatch({ type: 'SET_NOMINATE_VOTER_MODE', mode })
                      onRememberNominateVoterMode?.(mode)
                    }}
                    className="size-3.5 shrink-0 accent-[var(--accent)]"
                  />
                  <span>{label}</span>
                </label>
              )
            })}
          </div>

          {pending.nominateVoterMode !== 'none' && (
            <div className="mt-2.5 border-t border-[var(--line)] pt-2.5">
              {pending.nominateVoterMode === 'stats-only' && (
                <p className="mb-2 text-[11px] text-[var(--ink-muted)]">
                  已勾选玩家不会写入本条记录文本，但会自动计入本阶段「今日投票」统计。
                </p>
              )}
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
              {sortedPlayers.length > 0 ? (
                <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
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
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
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
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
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
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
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
          {actorHeading}…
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
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customStatusText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'status-from-custom' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回状态异常
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'death-revive') {
    return (
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
        <div className="overflow-hidden rounded-md border border-[var(--line)]">
        {DEATH_REVIVE_CATEGORIES.map((category, i) => (
          <button
            key={category.id}
            type="button"
            data-quick-pick-index={i < 9 ? i + 1 : undefined}
            onClick={() =>
              dispatch({ type: 'PICK_DEATH_REVIVE_CATEGORY', category })
            }
            className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40`}
          >
            <span>{category.label}</span>
            {showQuickDigits && i < 9 && (
              <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                {i + 1}
              </kbd>
            )}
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
      </div>
    )
  }

  if (recordPicker === 'death-revive-option' && pendingDeathReviveCategory) {
    return (
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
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
      </div>
    )
  }

  if (recordPicker === 'death-revive-target') {
    return (
      <div className="flex flex-col gap-2">
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) =>
            dispatch({ type: 'PICK_DEATH_REVIVE_TARGET', target: p })
          }
        />
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'death-revive-from-target',
            })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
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
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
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
          {actorHeading}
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
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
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
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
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
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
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
          {actorHeading}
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
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customClaimText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_CLAIM', commitDirectly: false })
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
                target: 'claim-picker-from-custom',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回角色列表
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'claim-role-followup') {
    const claimedRole = claimedAbilityContext?.activeRole
    const claimSuggestions = claimedAbilityContext?.report.suggestions ?? []
    const hasPendingClaimDraft = state.text.trim().length > 0

    return (
      <div
        data-testid="claim-role-followup"
        className="flex flex-col gap-2.5"
      >
        <div className="rounded-md border border-[var(--crystal)]/40 bg-[var(--bg-elevated)]/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--crystal)]">
              已选择声称角色
              {claimedRole ? ` · ${claimedRole.name}` : ''}
            </span>
            <span className="rounded bg-[var(--crystal)]/12 px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
              【声称】隔离模式
            </span>
          </div>
          {claimedAbilityContext?.report.abilityText && (
            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {claimedAbilityContext.report.abilityText}
            </p>
          )}
          {hasPendingClaimDraft ? (
            isEditing ? (
              <div className="mt-2.5 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'COMMIT_RECORD' })}
                  className="btn-primary min-h-10 w-full px-3 py-2 text-xs"
                >
                  保存修改
                </button>
              </div>
            ) : (
              <div className="mt-2.5 flex flex-col gap-1.5">
                <button
                  type="button"
                  data-testid="commit-claim-and-continue"
                  onClick={() =>
                    dispatch({ type: 'COMMIT_CLAIM_AND_CONTINUE_ACTIONS' })
                  }
                  className="btn-primary min-h-10 w-full px-3 py-2 text-xs"
                >
                  写入声称，并继续单条记录声称动作
                </button>
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'COMMIT_RECORD' })}
                  className="btn-secondary min-h-9 w-full px-3 py-1.5 text-xs"
                >
                  仅写入当前声称记录并关闭
                </button>
              </div>
            )
          ) : (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
              <span className="text-[11px] text-[var(--good)]">
                声称已写入，点下方快捷项可生成独立【声称】动作
              </span>
              <button
                type="button"
                onClick={() => dispatch({ type: 'CLOSE_COMPOSER' })}
                className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs"
              >
                完成关闭
              </button>
            </div>
          )}
        </div>

        <section
          data-testid="claim-followup-suggestions"
          aria-label="声称角色能力快捷补全"
          className="overflow-hidden rounded-md border border-[var(--crystal)]/40 bg-[var(--bg-elevated)]/65"
        >
          <div className="border-b border-[var(--line)] px-3 py-2">
            <span className="text-xs font-medium text-[var(--crystal)]">
              快捷补全 · {claimedRole ? `${claimedRole.name}` : '声称'}动作
            </span>
            <span className="ml-1.5 text-[11px] text-[var(--ink-muted)]">
              （生成「【声称】…」，不同步真实生死/中毒）
            </span>
          </div>
          {claimSuggestions.length > 0 ? (
            <div>
              {claimSuggestions.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'APPLY_CLAIMED_ABILITY_SUGGESTION',
                      suggestion: s,
                    })
                  }
                  className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
                    idx > 0 ? 'border-t border-[var(--line)]/70' : ''
                  }`}
                >
                  <PlayerActionIcon
                    id={s.icon}
                    className="size-4 shrink-0 text-[var(--crystal)]"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[var(--ink)]">
                      {s.label}
                    </span>
                    <span className="block text-[11px] text-[var(--ink-muted)]">
                      {s.hint}
                    </span>
                  </span>
                  <span className="shrink-0 rounded border border-[var(--crystal)]/40 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                    【声称】
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="px-3 py-2.5 text-xs text-[var(--ink-muted)]">
              该角色未匹配到特定动作，可使用下方通用【声称】记录。
            </p>
          )}
          <div className="grid grid-cols-3 border-t border-[var(--line)] bg-[var(--bg-deep)]/40 text-xs">
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'OPEN_CLAIMED_UNIVERSAL_ACTION',
                  actionId: 'choose',
                })
              }
              className="min-h-10 border-r border-[var(--line)] px-2 py-2 text-[var(--ink)] hover:bg-[var(--bg-panel)]"
            >
              【声称】选择…
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'OPEN_CLAIMED_UNIVERSAL_ACTION',
                  actionId: 'learn',
                })
              }
              className="min-h-10 border-r border-[var(--line)] px-2 py-2 text-[var(--ink)] hover:bg-[var(--bg-panel)]"
            >
              【声称】得知…
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'OPEN_CLAIMED_UNIVERSAL_ACTION',
                  actionId: 'custom',
                })
              }
              className="min-h-10 px-2 py-2 text-[var(--ink)] hover:bg-[var(--bg-panel)]"
            >
              【声称】自由写…
            </button>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!hasPendingClaimDraft}
            onClick={() =>
              dispatch({ type: 'ENTER_READY', openEditor: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            查看/编辑草稿
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'claim-followup-to-picker',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回动作选择
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'gain-ability-picker') {
    return (
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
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
      </div>
    )
  }

  if (recordPicker === 'gain-ability-custom') {
    return (
      <div className="rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {actorHeading}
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
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customAbilityText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_ABILITY', commitDirectly: false })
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
                target: 'gain-ability-from-custom',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            返回角色列表
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'mad') {
    return (
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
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
      <div className="flex flex-col gap-2">
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) =>
            dispatch({ type: 'PICK_MADNESS_TARGET', target: p })
          }
        />
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-substep' })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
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
          {actorHeading}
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
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!pending.customMadText.trim()}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_MAD', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            加入草稿继续编辑
          </button>
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-custom' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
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
          className="btn-primary min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? '保存修改' : '写入记录'}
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
              className="btn-secondary min-h-10 px-2 py-1.5 text-xs font-medium"
            >
              返回上一级
            </button>
          )}
          <button
            type="button"
            onClick={() => dispatch({ type: 'TOGGLE_EDITING_RAW_TEXT' })}
            className="btn-secondary min-h-10 px-2 py-1.5 text-xs"
          >
            {state.editingRawText ? '收起编辑' : '编辑原文'}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TO_HOME', clearDraft: false })}
            className="btn-secondary min-h-10 px-2 py-1.5 text-xs"
          >
            继续追加
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TO_HOME', clearDraft: true })}
            className="btn-secondary min-h-10 px-2 py-1.5 text-xs text-[var(--ink-muted)]"
          >
            清空重选
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'player') {
    const suggestions = pendingAbilityReport.suggestions
    const primarySuggestions = pendingAbilityReport.primarySuggestions
    const secondarySuggestions = pendingAbilityReport.secondarySuggestions
    const impairment = pendingAbilityReport.impairment
    const wikiEntry = pendingAbilityReport.wikiEntry
    const mechanics = pendingAbilityReport.mechanics ?? wikiEntry?.mechanics
    const jinxes = pendingAbilityReport.jinxes ?? []
    const gainedSummaries = pendingAbilityReport.gainedAbilitySummaries ?? []
    const gainedHeaderTag =
      gainedSummaries.length > 0
        ? `【${gainedSummaries.map((g) => g.roleName).join(' ')}】`
        : ''
    const isMultiPlayer = activeSubject?.kind === 'multi-player'
    const claimedRoles = claimedAbilityContext?.claimedRoles ?? []
    const activeClaimedRole = claimedAbilityContext?.activeRole
    const claimedSuggestions = claimedAbilityContext?.report.suggestions ?? []
    const shouldShowRecommendations =
      suggestions.length > 0 ||
      Boolean(impairment?.isImpaired) ||
      Boolean(wikiEntry) ||
      jinxes.length > 0 ||
      Boolean(pendingTruthHint)
    const applySuggestedAction = (s: AbilitySuggestion) =>
      dispatch({
        type: 'APPLY_ABILITY_SUGGESTION',
        suggestion: s,
        suppressSideEffects: Boolean(impairment?.isImpaired),
      })

    return (
      <div className="flex flex-col gap-2.5">
        {isMultiPlayer && (
          <div
            data-testid="multi-player-subject-banner"
            className="rounded-md border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/80 p-2.5 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--accent-soft)]">
                  共同行动主体（{activeSubject.memberPlayerIds.length} 人）
                </p>
                <p className="mt-1 leading-relaxed text-[var(--ink)]">
                  <EventLogText
                    text={activeSubject.actorToken}
                    roles={match.script.roles}
                    players={activePhasePlayers}
                  />
                </p>
              </div>
              <button
                type="button"
                onClick={() => dispatch({ type: 'OPEN_MULTI_PLAYER_SELECT' })}
                className="btn-secondary min-h-8 shrink-0 px-2 py-1 text-[11px]"
              >
                重新勾选
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] pt-2">
              <span className="text-[11px] text-[var(--ink-muted)]">
                动词前「一起」：
              </span>
              {(
                [
                  ['auto', '智能'],
                  ['on', '始终加'],
                  ['off', '不加'],
                ] as readonly [MultiPlayerTogetherMode, string][]
              ).map(([mode, label]) => {
                const active = pending.multiPlayerTogetherMode === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      dispatch({
                        type: 'SET_MULTI_PLAYER_TOGETHER_MODE',
                        mode,
                      })
                    }
                    className={`min-h-7 rounded border px-2 text-[11px] touch-manipulation ${
                      active
                        ? 'border-[var(--accent-soft)] bg-[var(--bg-panel)] font-medium text-[var(--accent-soft)]'
                        : 'border-[var(--line)] bg-[var(--bg-deep)]/50 text-[var(--ink-muted)]'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {shouldShowRecommendations && (
          <section
            aria-label="能力快捷推荐"
            className="overflow-hidden rounded-md border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/70"
          >
            <div className="border-b border-[var(--line)]/80 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--accent-soft)]">
                  能力快捷推荐
                  {pendingPlayerEffectiveRole?.name
                    ? ` · ${pendingPlayerEffectiveRole.name}`
                    : gainedHeaderTag
                      ? ' · '
                      : ''}
                  {gainedHeaderTag}
                </span>
                <div className="flex items-center gap-1.5">
                  {jinxes.length > 0 && (
                    <span className="rounded border border-[var(--brass)]/45 bg-[rgba(156,122,60,0.1)] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5B22]">
                      相克 {jinxes.length}
                    </span>
                  )}
                  {(wikiEntry || mechanics || jinxes.length > 0) && (
                    <button
                      type="button"
                      data-testid="wiki-reference-toggle"
                      aria-expanded={isWikiExpanded}
                      onClick={() =>
                        setExpandedWikiKey((cur) =>
                          cur === activeRoleScopeKey ? null : activeRoleScopeKey,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--crystal)] transition-colors hover:bg-[var(--bg-deep)]/60"
                    >
                      <span>百科速查</span>
                      <DisclosureChevronIcon
                        open={isWikiExpanded}
                        motionOn={motionOn}
                        className="size-2.5"
                      />
                    </button>
                  )}
                </div>
              </div>
              {pendingAbilityReport.abilityText && (
                <p
                  className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]"
                  title={pendingAbilityReport.abilityText}
                >
                  {pendingAbilityReport.abilityText}
                </p>
              )}
              {gainedSummaries.map(
                (g) =>
                  g.abilityText && (
                    <p
                      key={g.roleId}
                      className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]"
                      title={`【${g.roleName}】${g.abilityText}`}
                    >
                      <span className="font-medium text-[var(--accent-soft)]">
                        【{g.roleName}】
                      </span>
                      {g.abilityText}
                    </p>
                  ),
              )}
            </div>

            {impairment?.isImpaired && (
              <div
                data-testid="ability-impairment-banner"
                className="border-b border-[#D9A441]/45 bg-[#FEF6E6] px-3 py-2 text-[11px] leading-relaxed text-[#7A4A0B]"
              >
                <span className="mr-1 inline-flex items-center gap-1 align-middle font-semibold">
                  <AlertTriangleIcon className="size-3.5" />
                  <span>状态提示：</span>
                </span>
                {impairment.summary}
              </div>
            )}

            {pendingTruthHint && (
              <div className="border-b border-[var(--line)]/70 p-2">
                <TruthHelperBanner hint={pendingTruthHint} compact />
              </div>
            )}

            {isWikiExpanded && (wikiEntry || mechanics || jinxes.length > 0) && (
              <div
                data-testid="wiki-reference-panel"
                className="flex flex-col gap-2 border-b border-[var(--line)]/80 bg-[var(--bg-panel)]/70 px-3 py-2.5 text-xs text-[var(--ink)]"
              >
                {mechanics?.howToRun && (
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--crystal)]">
                      运作方式
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink)]">
                      {mechanics.howToRun}
                    </p>
                  </div>
                )}
                {mechanics?.reminders && mechanics.reminders.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--crystal)]">
                      提示标记
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {mechanics.reminders.map((rem) => (
                        <span
                          key={`${rem.label}:${rem.clearAt}`}
                          className="inline-flex items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink)]"
                        >
                          <span className="font-medium">{rem.label}</span>
                          <span className="text-[var(--ink-muted)]">
                            · {CLEAR_AT_LABEL[rem.clearAt]}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {mechanics?.rulesHighlights && mechanics.rulesHighlights.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--crystal)]">
                      规则要点
                    </p>
                    <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                      {mechanics.rulesHighlights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {jinxes.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-[#7A5B22]">
                      本局剧本相克（{jinxes.length}）
                    </p>
                    <ul className="mt-0.5 space-y-1 text-[11px] leading-relaxed text-[var(--ink)]">
                      {jinxes.map((j) => (
                        <li
                          key={`${j.roleAName}:${j.roleBName}:${j.edition}`}
                          className="rounded border border-[var(--brass)]/35 bg-[var(--bg-elevated)] px-2 py-1"
                        >
                          <span className="font-medium">
                            {j.roleAName} × {j.roleBName}：
                          </span>
                          {j.rule}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {wikiEntry?.name && (
                  <div className="pt-0.5">
                    <a
                      href={`https://clocktower-wiki.gstonegames.com/index.php?title=${encodeURIComponent(wikiEntry.name)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
                    >
                      在钟楼百科查看「{wikiEntry.name}」完整词条 ↗
                    </a>
                  </div>
                )}
              </div>
            )}

            <div>
              {primarySuggestions.map((s, idx) => (
                <SuggestionActionRow
                  key={s.id}
                  suggestion={s}
                  hasBorder={idx > 0}
                  showRelevanceReason={false}
                  onSelect={applySuggestedAction}
                />
              ))}
            </div>

            {secondarySuggestions.length > 0 && (
              <div className="border-t border-[var(--line)]/70">
                <button
                  type="button"
                  data-testid="secondary-suggestions-toggle"
                  aria-expanded={isSecondaryExpanded}
                  onClick={() =>
                    setExpandedSecondaryKey((cur) =>
                      cur === activeRoleScopeKey ? null : activeRoleScopeKey,
                    )
                  }
                  className="flex min-h-9 w-full items-center justify-between bg-[var(--bg-panel)]/55 px-3 py-1.5 text-[11px] font-medium text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-panel)]"
                >
                  <span>
                    其他时机 / 已用完动作（{secondarySuggestions.length}）
                  </span>
                  <DisclosureChevronIcon
                    open={isSecondaryExpanded}
                    motionOn={motionOn}
                    className="size-3"
                  />
                </button>
                {isSecondaryExpanded && (
                  <div className="border-t border-[var(--line)]/60 bg-[var(--bg-deep)]/25">
                    {secondarySuggestions.map((s, idx) => (
                      <SuggestionActionRow
                        key={s.id}
                        suggestion={s}
                        hasBorder={idx > 0}
                        showRelevanceReason
                        onSelect={applySuggestedAction}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
        {!isMultiPlayer && claimedRoles.length > 0 && activeClaimedRole && (
          <section
            data-testid="claimed-ability-suggestions"
            aria-label="声称能力快捷推荐"
            className="overflow-hidden rounded-md border border-[var(--crystal)]/40 bg-[var(--bg-elevated)]/70"
          >
            <div className="border-b border-[var(--line)]/80 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--crystal)]">
                  声称能力快捷推荐 · 【声称】{activeClaimedRole.name}
                </span>
                {claimedRoles.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {claimedRoles.map((cr) => {
                      const active = cr.id === activeClaimedRole.id
                      return (
                        <button
                          key={cr.id}
                          type="button"
                          onClick={() =>
                            dispatch({
                              type: 'SELECT_CLAIMED_ROLE_TAB',
                              roleId: cr.id,
                            })
                          }
                          className={`rounded border px-1.5 py-0.5 text-[10px] ${
                            active
                              ? 'border-[var(--crystal)] bg-[var(--bg-panel)] font-medium text-[var(--crystal)]'
                              : 'border-[var(--line)] bg-[var(--bg-deep)]/50 text-[var(--ink-muted)]'
                          }`}
                        >
                          {cr.name}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              {claimedAbilityContext?.report.abilityText && (
                <p
                  className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]"
                  title={claimedAbilityContext.report.abilityText}
                >
                  {claimedAbilityContext.report.abilityText}
                </p>
              )}
            </div>
            {claimedSuggestions.length > 0 && (
              <div>
                {claimedSuggestions.map((s, idx) => (
                  <button
                    key={`claimed-${activeClaimedRole.id}-${s.id}`}
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'APPLY_CLAIMED_ABILITY_SUGGESTION',
                        suggestion: s,
                      })
                    }
                    className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
                      idx > 0 ? 'border-t border-[var(--line)]/70' : ''
                    }`}
                  >
                    <PlayerActionIcon
                      id={s.icon}
                      className="size-4 shrink-0 text-[var(--crystal)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-[var(--ink)]">
                        {s.label}
                      </span>
                      <span className="block text-[11px] text-[var(--ink-muted)]">
                        {s.hint}
                      </span>
                    </span>
                    <span className="shrink-0 rounded border border-[var(--crystal)]/40 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                      【声称】
                    </span>
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-3 border-t border-[var(--line)]/80 bg-[var(--bg-deep)]/40 text-xs">
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'OPEN_CLAIMED_UNIVERSAL_ACTION',
                    actionId: 'choose',
                  })
                }
                className="min-h-9 border-r border-[var(--line)] px-2 py-1.5 text-[var(--ink)] hover:bg-[var(--bg-panel)]"
              >
                【声称】选择…
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'OPEN_CLAIMED_UNIVERSAL_ACTION',
                    actionId: 'learn',
                  })
                }
                className="min-h-9 border-r border-[var(--line)] px-2 py-1.5 text-[var(--ink)] hover:bg-[var(--bg-panel)]"
              >
                【声称】得知…
              </button>
              <button
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'OPEN_CLAIMED_UNIVERSAL_ACTION',
                    actionId: 'custom',
                  })
                }
                className="min-h-9 px-2 py-1.5 text-[var(--ink)] hover:bg-[var(--bg-panel)]"
              >
                【声称】自由写…
              </button>
            </div>
          </section>
        )}
        {(suggestions.length > 0 || (!isMultiPlayer && claimedRoles.length > 0)) && (
          <p className="px-0.5 text-[11px] text-[var(--ink-muted)]">全部动作</p>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {PLAYER_RECORD_ACTIONS.map((opt, i) => (
            <button
              key={opt.id}
              type="button"
              data-quick-pick-index={i < 9 ? i + 1 : undefined}
              onClick={() =>
                dispatch({ type: 'PICK_PLAYER_ACTION', action: opt })
              }
              className="flex min-h-11 items-center gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/45 px-2.5 py-2 text-left text-xs text-[var(--ink)] transition hover:border-[var(--accent-soft)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] touch-manipulation sm:text-sm"
            >
              <PlayerActionIcon
                id={opt.id}
                className="size-4 shrink-0 text-[var(--ink-muted)]"
              />
              <span className="min-w-0 flex-1 truncate">{opt.label}</span>
              {showQuickDigits && i < 9 && (
                <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                  {i + 1}
                </kbd>
              )}
            </button>
          ))}
        </div>
        <div className="overflow-hidden rounded-md border border-[var(--line)]">
          {state.session?.entryPlayerId ? (
            <button
              type="button"
              data-composer-back="true"
              onClick={() =>
                dispatch({
                  type: 'SWITCH_TO_ROOT_PICKER',
                  clearEntryPlayer: true,
                })
              }
              className="flex min-h-10 w-full items-center justify-center bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink-muted)] touch-manipulation"
            >
              切换为群体 / 全局记录
            </button>
          ) : (
            <button
              type="button"
              data-composer-back="true"
              onClick={() => dispatch({ type: 'SWITCH_TO_ROOT_PICKER' })}
              className="flex min-h-10 w-full items-center justify-center bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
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
          多选玩家（共同行动）
        </p>
        <button
          type="button"
          data-testid="open-multi-player-select"
          onClick={() => dispatch({ type: 'OPEN_MULTI_PLAYER_SELECT' })}
          className="flex min-h-12 w-full items-center justify-between gap-2 rounded-md border border-[var(--accent-soft)]/45 bg-[var(--bg-elevated)] px-3 py-2 text-left touch-manipulation hover:border-[var(--accent-soft)]"
        >
          <span className="min-w-0">
            <span className="block text-sm font-medium text-[var(--ink)]">
              勾选多名玩家共同记录
            </span>
            <span className="block text-[11px] text-[var(--ink-muted)]">
              像投票勾选一样快选多人，整体执行选择、得知、状态异常、死亡等动作
            </span>
          </span>
          <span aria-hidden className="shrink-0 text-xs text-[var(--accent-soft)]">
            ›
          </span>
        </button>
      </div>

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
              data-quick-pick-index={i < 9 ? i + 1 : undefined}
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
              <span className="flex shrink-0 items-center gap-1.5">
                {showQuickDigits && i < 9 && (
                  <kbd className="hidden rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                    {i + 1}
                  </kbd>
                )}
                <span
                  aria-hidden
                  className="text-xs text-[var(--ink-muted)]"
                >
                  ›
                </span>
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
