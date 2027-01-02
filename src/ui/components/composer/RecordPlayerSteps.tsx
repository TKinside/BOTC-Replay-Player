import { useMemo, useState, type Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import {
  inferAbilitySuggestionReport,
  type AbilitySuggestion,
  type AbilitySuggestionReport,
} from '@/lib/abilitySuggestions'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { WikiReminderClearAt } from '@/lib/wikiRoleIndex'
import {
  defaultAlignmentForFaction,
  normalizeCustomAlignmentLabel,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import {
  NO_ABILITY_STATUS_LABEL,
  type PlayerLiveStatus,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import { shouldAutoFocusRoleSearch } from '@/lib/roleAssignFlow'

function shouldAutoFocusInput(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return shouldAutoFocusRoleSearch({
    hasFineHoverPointer: window.matchMedia('(hover: hover) and (pointer: fine)')
      .matches,
    hasCoarsePointer: window.matchMedia('(pointer: coarse)').matches,
  })
}
import {
  previewCustomAlignmentColor,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'
import type { ClaimedAbilityContext } from '../../hooks/useRecordComposer'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { getFactionLabel } from '../../lib/factionColor'
import {
  getGlobalRecordActions,
  getGroupEntityOptions,
} from '../../lib/groupRecordActions'
import {
  getAlignmentChangeOptions,
  getDeathReviveCategories,
  getMadnessOptions,
  getNominateExecuteOptions,
  getPlayerRecordActions,
  normalizeCustomStatusLabel,
  PlayerActionIcon,
  getRoleChangeOptions,
  getStatusAnomalyGroups,
} from '../../lib/playerRecordActions'
import {
  getClaimFactionOrAlignmentChips,
  NOMINATE_SPLIT_START_OPTION_ID,
  playerLogLabel,
  playerOptionLabel,
  sanitizeClaimSuggestion,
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
import { RoleMentionInput } from '../RoleMentionInput'
import { CausePlayerBanner } from './CausePlayerBanner'
import { CompactSeatGrid } from './CompactSeatGrid'
import { AbilityChangeStep } from './AbilityChangeStep'
import { RoleChangeOverridePanel } from './RoleChangeOverridePanel'
import { TruthHelperBanner } from './TruthHelperBanner'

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
  const { locale, t } = useLocale('composer')
  return (
    <button
      type="button"
      data-testid={
        suggestion.sourceRoleName
          ? `gained-ability-suggestion-${suggestion.sourceRoleName}`
          : undefined
      }
      data-focused-slot={suggestion.isFocusedSlot ? 'true' : undefined}
      onClick={() => onSelect(suggestion)}
      className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
        hasBorder ? 'border-t border-[var(--line)]/70' : ''
      } ${
        suggestion.isFocusedSlot
          ? 'border-l-2 border-l-[var(--brass)] bg-[var(--brass)]/[0.08]'
          : ''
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
              {locale === 'en'
                ? `[${suggestion.sourceRoleName}]`
                : `【${suggestion.sourceRoleName}】`}
            </span>
          )}
          {suggestion.label}
        </span>
        <span className="block text-[11px] text-[var(--ink-muted)]">
          {suggestion.hint}
        </span>
      </span>
      {suggestion.isFocusedSlot && (
        <span className="shrink-0 rounded border border-[var(--brass)]/50 bg-[var(--brass)]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#7A5B22]">
          {t('playerSteps.focusedNightSlotTag')}
        </span>
      )}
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
  customQuickActionsCount?: number
  onManageCustomQuickActions?: () => void
  scriptGlobalQuickActionReport?: {
    primarySuggestions: AbilitySuggestion[]
    secondarySuggestions: AbilitySuggestion[]
  }
  scriptGlobalQuickActionsCount?: number
  onManageScriptGlobalQuickActions?: () => void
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
  customQuickActionsCount = 0,
  onManageCustomQuickActions,
  scriptGlobalQuickActionReport,
  scriptGlobalQuickActionsCount = 0,
  onManageScriptGlobalQuickActions,
  showQuickDigits = false,
  onRememberNominateVoterMode,
  onSelectDraftImages,
}: Props) {
  const { locale, t } = useLocale('composer')
  const td = (
    key: string,
    zhFallback: string,
    enFallback: string,
    vars?: Record<string, string | number>,
  ): string => {
    const defaultValue = locale === 'en' ? enFallback : zhFallback
    return (t as (k: string, opts: Record<string, unknown>) => string)(key, {
      defaultValue,
      ...(vars ?? {}),
    })
  }
  const motionOn = useMotionEnabled()
  const { pending, recordPicker } = state
  const isEditing = Boolean(state.session?.editingEventId)
  const actorHeading =
    activeSubject?.displayLabel ?? t('playerSteps.playerFallback')
  const showCauseBanner = !pending.claimActionMode && !state.proxyReport?.active
  const [expandedWikiKey, setExpandedWikiKey] = useState<string | null>(null)
  const [expandedSecondaryKey, setExpandedSecondaryKey] = useState<string | null>(null)
  const [expandedGlobalSecondary, setExpandedGlobalSecondary] = useState(false)
  const [proxyTargetExpanded, setProxyTargetExpanded] = useState(false)
  const proxyRoleDef =
    state.proxyReport?.active && state.proxyReport.roleId
      ? match.script.roles.find((r) => r.id === state.proxyReport!.roleId)
      : undefined
  const proxyAbilityReport = useMemo(() => {
    if (!proxyRoleDef) return null
    const raw = inferAbilitySuggestionReport(proxyRoleDef, { locale })
    return {
      ...raw,
      suggestions: raw.suggestions.map(sanitizeClaimSuggestion),
    }
  }, [proxyRoleDef, locale])
  const activeRoleScopeKey = `${pendingPlayer?.id ?? ''}:${pendingPlayerEffectiveRole?.id ?? ''}`
  const isWikiExpanded = expandedWikiKey === activeRoleScopeKey
  const isSecondaryExpanded = expandedSecondaryKey === activeRoleScopeKey
  const deathReviveCategories = getDeathReviveCategories(locale)
  const nominateExecuteOptions = getNominateExecuteOptions(locale)
  const statusAnomalyGroups = getStatusAnomalyGroups(locale)
  const roleChangeOptions = getRoleChangeOptions(locale)
  const alignmentChangeOptions = getAlignmentChangeOptions(locale)
  const madnessOptions = getMadnessOptions(locale)
  const playerRecordActions = getPlayerRecordActions(locale)
  const groupEntityOptions = getGroupEntityOptions(locale)
  const globalRecordActions = getGlobalRecordActions(locale)
  const clearAtLabel = (clearAt: WikiReminderClearAt) =>
    clearAt === 'dawn'
      ? t('playerSteps.clearRuleDawn')
      : clearAt === 'dusk'
        ? t('playerSteps.clearRuleDusk')
        : clearAt === 'never'
          ? t('playerSteps.clearRuleNever')
          : t('playerSteps.clearRuleUnknown')
  const pendingDeathReviveCategory = pending.pendingDeathReviveCategoryId
    ? deathReviveCategories.find(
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
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            {t('playerSteps.checkedPlayersCount', { count: pickedCount })}
          </span>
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
              {t('playerSteps.selectAll')}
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
              {t('playerSteps.alive')}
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
              {t('playerSteps.good')}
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
              {t('playerSteps.evil')}
            </button>
            {pickedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  dispatch({ type: 'SET_MULTI_PLAYER_IDS', playerIds: [] })
                }
                className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {t('playerSteps.clear')}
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
                  className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-[2px] border px-2.5 py-1.5 text-xs select-none transition ${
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
                    {playerOptionLabel(match, p, locale)}
                  </span>
                  {dead && (
                    <span className="shrink-0 rounded bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] text-[var(--ink-muted)]">
                      {t('playerSteps.deadBadge')}
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        ) : (
          <p className="text-xs text-[var(--ink-muted)]">
            {t('playerSteps.noPlayersTable')}
          </p>
        )}

        <button
          type="button"
          disabled={pickedCount === 0}
          onClick={() => dispatch({ type: 'CONFIRM_MULTI_PLAYERS' })}
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {pickedCount === 1
            ? t('playerSteps.nextSingleActor')
            : t('playerSteps.nextMultiActor', { count: pickedCount })}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'root-from-multi-select',
            })
          }
          className="btn-secondary mt-2 min-h-10 w-full px-3 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('playerSteps.backToSubjects')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'nominate-execute') {
    const firstOpt = nominateExecuteOptions[0]
    const restOpts = nominateExecuteOptions.slice(1)
    return (
      <div className="flex flex-col gap-2">
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
            note={t('playerSteps.causeOnlyExecutionNote')}
          />
        )}
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {firstOpt && (
          <button
            key={firstOpt.id}
            type="button"
            data-quick-pick-index={1}
            onClick={() =>
              dispatch({ type: 'PICK_NOMINATE_EXECUTE_OPTION', option: firstOpt })
            }
            className="flex min-h-12 w-full items-center justify-between gap-2 bg-[var(--bg-deep)]/40 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation"
          >
            <span>{firstOpt.label}</span>
            {showQuickDigits && (
              <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                1
              </kbd>
            )}
          </button>
        )}
        <button
          key={NOMINATE_SPLIT_START_OPTION_ID}
          type="button"
          data-testid="nominate-split-start-btn"
          data-quick-pick-index={2}
          onClick={() => dispatch({ type: 'START_NOMINATE_SPLIT' })}
          className="flex min-h-12 w-full items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-elevated)]/75 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation hover:bg-[var(--bg-elevated)]"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium">
              {td(
                'playerSteps.nominateSplitStartLabel',
                '发起提名（插发言/对话后记票）',
                'Start Nomination (speak/discuss, then count votes)',
              )}
            </span>
            <span className="mt-0.5 block text-[11px] text-[var(--ink-muted)]">
              {td(
                'playerSteps.nominateSplitStartHint',
                '先写入提名开启记录，可在日志插发言后再独立记票',
                'Logs opening first; insert speeches/notes before counting votes',
              )}
            </span>
          </span>
          {showQuickDigits && (
            <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
              2
            </kbd>
          )}
        </button>
        {restOpts.map((opt, idx) => {
          const quickIdx = idx + 3
          return (
            <button
              key={opt.id}
              type="button"
              data-quick-pick-index={quickIdx <= 9 ? quickIdx : undefined}
              onClick={() =>
                dispatch({ type: 'PICK_NOMINATE_EXECUTE_OPTION', option: opt })
              }
              className="flex min-h-12 w-full items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation"
            >
              <span>{opt.label}</span>
              {showQuickDigits && quickIdx <= 9 && (
                <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                  {quickIdx}
                </kbd>
              )}
            </button>
          )
        })}
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'nominate-execute' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToActions')}
        </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'nominate-target') {
    const isSplitStart = state.nominationSplit?.kind === 'start'
    return (
      <div className="flex flex-col gap-2">
        {isSplitStart && (
          <p className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)]/80 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {td(
              'playerSteps.nominateSplitTargetHint',
              '选定目标后将立即写入独立提名开启记录，随后可在操作台插发言并记票。',
              'Picking a target immediately logs the nomination opening so you can add speeches and count votes later.',
            )}
          </p>
        )}
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) => dispatch({ type: 'PICK_NOMINATE_TARGET', target: p })}
        />
        {isSplitStart && (
          <button
            type="button"
            data-testid="nominate-split-storyteller-btn"
            onClick={() => dispatch({ type: 'PICK_NOMINATE_SPLIT_STORYTELLER' })}
            className="btn-secondary min-h-10 w-full px-3 py-2 text-xs text-[var(--ink)]"
          >
            {td(
              'playerSteps.nominateSplitStorytellerBtn',
              '提名说书人（无神论者在场）',
              'Nominate Storyteller (Atheist)',
            )}
          </button>
        )}
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'nominate-execute' })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          {t('playerSteps.backToNominate')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'nominate-votes') {
    const isSplitVote = state.nominationSplit?.kind === 'vote'
    const targetPlayer = pending.pendingNominateTargetId
      ? activePhasePlayers.find((p) => p.id === pending.pendingNominateTargetId)
      : undefined
    const targetLabel =
      pending.pendingNominateOptionId === 'nominate-storyteller'
        ? t('playerSteps.storytellerTarget')
        : pending.pendingNominateTargetId && targetPlayer
          ? playerLogLabel(match, targetPlayer, locale)
          : t('playerSteps.playerTargetFallback')
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {isSplitVote && (
          <p className="mb-1 text-[11px] font-medium text-[var(--brass)]">
            {td(
              'playerSteps.nominateSplitVoteHeading',
              '结算提名投票',
              'Close Nomination & Count Votes',
            )}
          </p>
        )}
        <p className="mb-2 text-sm text-[var(--ink)]">
          {locale === 'en'
            ? `${actorHeading} ${t('playerSteps.nominatedVerb')} ${targetLabel}`
            : `${actorHeading}${t('playerSteps.nominatedVerb')}${targetLabel}`}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('playerSteps.votesLabel')}
          <div className="mt-1 flex items-center gap-1.5">
            <button
              type="button"
              aria-label={t('playerSteps.decreaseVotesAria')}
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
              className="min-h-11 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-center text-base text-[var(--ink)] tabular-nums sm:text-sm"
              value={pending.nominateVoteCount}
              onChange={(e) =>
                dispatch({ type: 'SET_NOMINATE_VOTE_COUNT', value: e.target.value })
              }
            />
            <button
              type="button"
              aria-label={t('playerSteps.increaseVotesAria')}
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
              className={`min-h-9 min-w-9 rounded-[2px] border px-2 text-sm tabular-nums touch-manipulation ${
                pending.nominateVoteCount === String(n)
                  ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)]'
              }`}
            >
              {n}
            </button>
          ))}
        </div>

        <div className="mt-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-2.5">
          <p className="mb-2 text-xs font-medium text-[var(--ink)]">
            {t('playerSteps.voterModeLabel')}
          </p>
          <div
            className="flex flex-col gap-1.5"
            role="radiogroup"
            aria-label={t('playerSteps.voterModeLabel')}
          >
            {(
              [
                ['none', t('playerSteps.voterModeNone')],
                ['show', t('playerSteps.voterModeShow')],
                ['stats-only', t('playerSteps.voterModeStats')],
              ] as const
            ).map(([mode, label]) => {
              const active = pending.nominateVoterMode === mode
              return (
                <label
                  key={mode}
                  className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-[2px] border px-2.5 py-1.5 text-xs select-none transition ${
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
                  {t('playerSteps.voterStatsHint')}
                </p>
              )}
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)]">
                <span>
                  {t('playerSteps.checkedCount', {
                    count: pending.nominateVoterIds.length,
                  })}
                </span>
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
                      {t('playerSteps.syncVotesCount', {
                        count: pending.nominateVoterIds.length,
                      })}
                    </button>
                  )}
                  {pending.nominateVoterIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'CLEAR_NOMINATE_VOTERS' })}
                      className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
                    >
                      {t('playerSteps.clear')}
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
                        className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-[2px] border px-2 py-1.5 text-xs select-none transition ${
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
                          {playerOptionLabel(match, p, locale)}
                        </span>
                      </label>
                    )
                  })}
                </div>
              ) : (
                <p className="text-xs text-[var(--ink-muted)]">
                  {t('playerSteps.noPlayers')}
                </p>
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'CONFIRM_NOMINATE_VOTES', commitDirectly: false })
            }
            className="min-h-10 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-xs text-[var(--ink)] touch-manipulation"
          >
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'nominate-votes-back',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {isSplitVote
              ? t('modal.cancel')
              : pending.pendingNominateOptionId === 'nominate-storyteller'
                ? t('playerSteps.backToNominate')
                : t('playerSteps.backToPlayerList')}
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
        {statusAnomalyGroups.map((group) => {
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
              <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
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
                    {t('playerSteps.releaseCustomStatus', { label: customLabel })}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'player-from-status' })
          }
          className="flex min-h-11 w-full items-center justify-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToActions')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'status-anomaly-custom') {
    const isReleaseMode =
      pending.pendingStatusOptionId === 'release-custom-status'
    const activeCustomStatuses = pendingPlayer
      ? (liveStatusSync.byPlayerId.get(pendingPlayer.id)?.customStatuses ?? [])
      : []
    const activeCustomSet = new Set(activeCustomStatuses)
    const quickPickStatuses = isReleaseMode
      ? activeCustomStatuses
      : Array.from(liveStatusSync.customStatusColors.keys()).filter(
          (lbl) => lbl !== NO_ABILITY_STATUS_LABEL && !activeCustomSet.has(lbl),
        )
    const normalizedCustomStatus = normalizeCustomStatusLabel(
      pending.customStatusText,
    )

    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <div className="mb-2.5 inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5 text-xs">
          <button
            type="button"
            aria-pressed={!isReleaseMode}
            data-testid="custom-status-mode-add"
            onClick={() =>
              dispatch({
                type: 'SET_STATUS_ANOMALY_CUSTOM_MODE',
                optionId: 'custom-status',
              })
            }
            className={`min-h-8 rounded-[2px] px-2.5 py-1 text-xs transition-colors touch-manipulation ${
              !isReleaseMode
                ? 'bg-[var(--bg-elevated)] font-semibold text-[var(--ink)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('playerSteps.customStatusModeAdd')}
          </button>
          <button
            type="button"
            aria-pressed={isReleaseMode}
            data-testid="custom-status-mode-remove"
            onClick={() =>
              dispatch({
                type: 'SET_STATUS_ANOMALY_CUSTOM_MODE',
                optionId: 'release-custom-status',
              })
            }
            className={`min-h-8 rounded-[2px] px-2.5 py-1 text-xs transition-colors touch-manipulation ${
              isReleaseMode
                ? 'bg-[var(--bg-elevated)] font-semibold text-[var(--ink)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('playerSteps.customStatusModeRemove')}
          </button>
        </div>

        <p className="mb-2 text-sm text-[var(--ink)]">
          {locale === 'en'
            ? `${actorHeading} ${t(
                isReleaseMode
                  ? 'playerSteps.customStatusReleaseVerb'
                  : 'playerSteps.customStatusGainVerb',
              )}`
            : `${actorHeading}${t(
                isReleaseMode
                  ? 'playerSteps.customStatusReleaseVerb'
                  : 'playerSteps.customStatusGainVerb',
              )}`}
        </p>

        {quickPickStatuses.length > 0 && (
          <div className="mb-2.5">
            <p className="mb-1 text-[11px] text-[var(--ink-muted)]">
              {t(
                isReleaseMode
                  ? 'playerSteps.customStatusQuickPickRemove'
                  : 'playerSteps.customStatusQuickPickAdd',
              )}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {quickPickStatuses.map((label) => (
                <button
                  key={label}
                  type="button"
                  data-testid={`custom-status-quick-chip-${label}`}
                  onClick={() =>
                    dispatch({
                      type: 'SET_CUSTOM_STATUS_TEXT',
                      value: normalizeCustomStatusLabel(label),
                    })
                  }
                  className="min-h-7 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--brass)] touch-manipulation"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="block text-xs text-[var(--ink-muted)]">
          {t('playerSteps.customStatusLabel')}
          <input
            type="text"
            autoFocus={shouldAutoFocusInput()}
            className="mt-1 min-h-11 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('playerSteps.customStatusPlaceholder')}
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
          disabled={!normalizedCustomStatus}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!normalizedCustomStatus}
            onClick={() =>
              dispatch({ type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: false })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs"
          >
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'status-from-custom' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.backToStatusAnomaly')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'death-revive') {
    const trueRoleId =
      pendingPlayer?.cognitiveOverrideRoleId ?? pendingPlayer?.roleId
    const liveStatus = pendingPlayer
      ? (liveStatusSync.byPlayerId.get(pendingPlayer.id) as
          | (PlayerLiveStatus & { fakeDead?: boolean; livingCorpse?: boolean })
          | undefined)
      : undefined
    const showZombuulHint =
      !pending.claimActionMode &&
      trueRoleId?.toLowerCase() === 'zombuul' &&
      !liveStatus?.dead &&
      !liveStatus?.fakeDead &&
      !liveStatus?.livingCorpse

    return (
      <div className="flex flex-col gap-2">
        {showZombuulHint && (
          <div
            data-testid="zombuul-fake-death-hint"
            className="flex items-start gap-2 rounded-[2px] border border-[var(--accent)]/45 bg-[var(--accent)]/[0.08] px-3 py-2 text-xs leading-relaxed text-[var(--accent)]"
          >
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span className="font-medium">
              {td(
                'playerSteps.zombuulFirstDeathHint',
                '该角色为活尸，首次死亡建议选假死',
                'This player is the Zombuul — Fake Death is recommended on first death',
              )}
            </span>
          </div>
        )}
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {deathReviveCategories.map((category, i) => (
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
          data-testid="death-option-fake-dead"
          data-quick-pick-index={deathReviveCategories.length + 1}
          onClick={() =>
            dispatch({ type: 'PICK_SPECIAL_DEATH_STATE', stateKind: 'fake-dead' })
          }
          className={`flex min-h-12 w-full items-center justify-between gap-2 border-t border-[var(--line)] px-3 py-2.5 text-left text-sm touch-manipulation ${
            showZombuulHint
              ? 'bg-[var(--accent)]/[0.08] font-medium text-[var(--accent)]'
              : 'bg-[var(--bg-deep)]/40 text-[var(--ink)]'
          }`}
        >
          <span>
            {td(
              'playerSteps.deathFakeDeadLabel',
              '假死（真实存活 · 广场显死）',
              'Fake Death (Really Alive · Appears Dead)',
            )}
          </span>
          {showQuickDigits && deathReviveCategories.length + 1 <= 9 && (
            <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
              {deathReviveCategories.length + 1}
            </kbd>
          )}
        </button>
        <button
          type="button"
          data-testid="death-option-living-corpse"
          data-quick-pick-index={deathReviveCategories.length + 2}
          onClick={() =>
            dispatch({
              type: 'PICK_SPECIAL_DEATH_STATE',
              stateKind: 'living-corpse',
            })
          }
          className="flex min-h-12 w-full items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation"
        >
          <span>
            {td(
              'playerSteps.deathLivingCorpseLabel',
              '活尸（真实死亡 · 广场显活）',
              'Living Corpse (Really Dead · Appears Alive)',
            )}
          </span>
          {showQuickDigits && deathReviveCategories.length + 2 <= 9 && (
            <kbd className="hidden shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
              {deathReviveCategories.length + 2}
            </kbd>
          )}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-death-revive',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToActions')}
        </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'death-revive-option' && pendingDeathReviveCategory) {
    const isDeathCategory = pendingDeathReviveCategory.id === 'death'
    const trueRoleId =
      pendingPlayer?.cognitiveOverrideRoleId ?? pendingPlayer?.roleId
    const liveStatus = pendingPlayer
      ? (liveStatusSync.byPlayerId.get(pendingPlayer.id) as
          | (PlayerLiveStatus & { fakeDead?: boolean; livingCorpse?: boolean })
          | undefined)
      : undefined
    const showZombuulHint =
      isDeathCategory &&
      !pending.claimActionMode &&
      trueRoleId?.toLowerCase() === 'zombuul' &&
      !liveStatus?.dead &&
      !liveStatus?.fakeDead &&
      !liveStatus?.livingCorpse

    return (
      <div className="flex flex-col gap-2">
        {showZombuulHint && (
          <div
            data-testid="zombuul-fake-death-hint"
            className="flex items-start gap-2 rounded-[2px] border border-[var(--accent)]/45 bg-[var(--accent)]/[0.08] px-3 py-2 text-xs leading-relaxed text-[var(--accent)]"
          >
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
            <span className="font-medium">
              {td(
                'playerSteps.zombuulFirstDeathHint',
                '该角色为活尸，首次死亡建议选假死',
                'This player is the Zombuul — Fake Death is recommended on first death',
              )}
            </span>
          </div>
        )}
        {showCauseBanner && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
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
        {isDeathCategory && (
          <>
            <button
              type="button"
              data-testid="death-sub-option-fake-dead"
              onClick={() =>
                dispatch({
                  type: 'PICK_SPECIAL_DEATH_STATE',
                  stateKind: 'fake-dead',
                })
              }
              className={`flex min-h-12 w-full items-center border-t border-[var(--line)] px-3 py-2.5 text-left text-sm touch-manipulation ${
                showZombuulHint
                  ? 'bg-[var(--accent)]/[0.08] font-medium text-[var(--accent)]'
                  : 'bg-[var(--bg-deep)]/40 text-[var(--ink)]'
              }`}
            >
              {td(
                'playerSteps.deathFakeDeadLabel',
                '假死（真实存活 · 广场显死）',
                'Fake Death (Really Alive · Appears Dead)',
              )}
            </button>
            <button
              type="button"
              data-testid="death-sub-option-living-corpse"
              onClick={() =>
                dispatch({
                  type: 'PICK_SPECIAL_DEATH_STATE',
                  stateKind: 'living-corpse',
                })
              }
              className="flex min-h-12 w-full items-center border-t border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation"
            >
              {td(
                'playerSteps.deathLivingCorpseLabel',
                '活尸（真实死亡 · 广场显活）',
                'Living Corpse (Really Dead · Appears Alive)',
              )}
            </button>
          </>
        )}
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'death-revive-from-option',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToDeathRevive')}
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
            ? t('playerSteps.backToCategory', {
                label: pendingDeathReviveCategory.label,
              })
            : t('playerSteps.backPrev')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change') {
    const canPickOtherTarget =
      !pending.pendingRoleChangeFromStoryteller &&
      !pending.claimActionMode &&
      activeSubject?.kind === 'player'
    const selfPlayerId = activeSubject?.kind === 'player' ? activeSubject.player.id : null
    const isOtherTarget = Boolean(
      pending.pendingRoleChangeTargetPlayerId &&
        selfPlayerId &&
        pending.pendingRoleChangeTargetPlayerId !== selfPlayerId,
    )
    return (
      <div className="flex flex-col gap-2">
        {canPickOtherTarget && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs">
            <span className="shrink-0 text-[11px] text-[var(--ink-muted)]">
              {t('playerSteps.targetLabel')}
            </span>
            <button
              type="button"
              aria-pressed={!isOtherTarget}
              data-testid="role-change-target-self-btn"
              onClick={() =>
                dispatch({ type: 'SET_ROLE_CHANGE_TARGET_PLAYER', playerId: null })
              }
              className={`min-h-7 rounded-[2px] border px-2 text-[11px] touch-manipulation transition-colors ${
                !isOtherTarget
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
              }`}
            >
              {t('playerSteps.targetSelf')}
            </button>
            <select
              aria-label={t('playerSteps.targetOther')}
              data-testid="role-change-target-other-select"
              value={isOtherTarget ? (pending.pendingRoleChangeTargetPlayerId ?? '') : ''}
              onChange={(e) =>
                dispatch({
                  type: 'SET_ROLE_CHANGE_TARGET_PLAYER',
                  playerId: e.target.value || null,
                })
              }
              className="min-h-7 min-w-28 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            >
              <option value="">{t('playerSteps.targetOtherPlaceholder')}</option>
              {sortedPlayers
                .filter((p) => p.id !== selfPlayerId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {playerOptionLabel(match, p, locale)}
                  </option>
                ))}
            </select>
          </div>
        )}
        {showCauseBanner && !pending.pendingRoleChangeFromStoryteller && (
          <CausePlayerBanner
            match={match}
            sortedPlayers={sortedPlayers}
            causePlayerId={pending.pendingCausePlayerId}
            dispatch={dispatch}
          />
        )}
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {roleChangeOptions.map((opt, i) => (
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
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-role-change',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToActions')}
        </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'role-change-role') {
    const rcTargetId =
      pending.pendingRoleChangeTargetPlayerId ?? pending.pendingPlayerId
    const rcTargetPlayer = rcTargetId
      ? sortedPlayers.find((p) => p.id === rcTargetId)
      : undefined
    const targetCurrentPerceivedRole = rcTargetPlayer?.roleId
      ? match.script.roles.find((r) => r.id === rcTargetPlayer.roleId)
      : undefined
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {match.script.roles.length > 0 ? (
            <>
              <RoleChangeOverridePanel
                enabled={pending.pendingRoleChangeOverrideEnabled}
                overrideRole={pendingRoleChangeOverrideRole}
                perceivedRole={pendingRoleChangeRole}
                targetCurrentPerceivedRole={targetCurrentPerceivedRole}
                cognitiveOverrideRoles={cognitiveOverrideRoles}
                dispatch={dispatch}
              />

              {pending.pendingRoleChangeOverrideEnabled && (
                <p className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
                  {t('playerSteps.pickPerceivedPrompt')}
                </p>
              )}

              <label className="mb-2.5 block text-xs">
                <span className="sr-only">{t('playerSteps.searchRolesSr')}</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('playerSteps.searchRolesPlaceholder')}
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
                            dispatch({ type: 'PICK_ROLE_CHANGE_ROLE', role })
                          }
                          className={`min-h-9 rounded-[2px] touch-manipulation ${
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
                    {t('playerSteps.noMatchRole', {
                      query: pending.roleChangeQuery.trim(),
                    })}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {t('playerSteps.emptyScriptRoles')}
            </p>
          )}
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'role-change-from-role',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToRoleChange')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change-alignment') {
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {alignmentChangeOptions.map((opt, i) => (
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
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'role-change-from-alignment',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {pending.pendingRoleChangeOptionId === 'role-and-alignment'
            ? t('playerSteps.backToRoleList')
            : t('playerSteps.backToRoleChange')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'role-change-alignment-custom') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {locale === 'en'
            ? `${actorHeading} ${t('playerSteps.nowIs')}${
                pendingRoleChangeRole
                  ? pendingRoleChangeOverrideRole
                    ? t('playerSteps.nowIsOverride', {
                        override: localizeRoleName(
                          pendingRoleChangeOverrideRole,
                          locale,
                        ),
                        perceived: localizeRoleName(pendingRoleChangeRole, locale),
                      }).replace(/^…/, '')
                    : t('playerSteps.nowIsSingle', {
                        role: localizeRoleName(pendingRoleChangeRole, locale),
                      }).replace(/^…/, '')
                  : '…'
              }`
            : `${actorHeading}${t('playerSteps.nowIs')}${
                pendingRoleChangeRole
                  ? pendingRoleChangeOverrideRole
                    ? t('playerSteps.nowIsOverride', {
                        override: localizeRoleName(
                          pendingRoleChangeOverrideRole,
                          locale,
                        ),
                        perceived: localizeRoleName(pendingRoleChangeRole, locale),
                      })
                    : t('playerSteps.nowIsSingle', {
                        role: localizeRoleName(pendingRoleChangeRole, locale),
                      })
                  : '…'
              }`}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('playerSteps.customAlignmentLabel')}
          <input
            type="text"
            autoFocus={shouldAutoFocusInput()}
            className="mt-1 min-h-11 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('playerSteps.customAlignmentPlaceholder')}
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
            <span>{t('playerSteps.willLogAs')}</span>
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
              {normalizeCustomAlignmentLabel(
                pending.customAlignmentText,
                locale,
              )}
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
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
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'role-change-alignment-from-custom',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.backToAlignments')}
          </button>
        </div>
      </div>
    )
  }

  if (
    state.proxyReport?.active &&
    state.proxyReport.step === 'role-picker' &&
    recordPicker === 'claim-role-picker'
  ) {
    const selectedTarget = state.proxyReport.targetPlayerId
      ? sortedPlayers.find((p) => p.id === state.proxyReport!.targetPlayerId)
      : undefined
    return (
      <div
        data-testid="proxy-role-picker"
        className="flex flex-col gap-2.5"
      >
        <div className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--brass)]/[0.08] px-3 py-2 text-[11px] font-medium text-[#7A5B22]">
          {td(
            'playerSteps.proxyIsolationBanner',
            '【代报】隔离模式 · 仅作信息记录，不修改真实状态',
            '[Proxy] Isolated Mode · Logged as info only, never mutates real state',
          )}
        </div>

        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/75">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              data-testid="proxy-target-player-toggle"
              aria-expanded={proxyTargetExpanded}
              onClick={() => setProxyTargetExpanded((v) => !v)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs text-[var(--ink)] touch-manipulation"
            >
              <DisclosureChevronIcon
                open={proxyTargetExpanded}
                motionOn={motionOn}
                className="size-3 shrink-0 text-[var(--ink-muted)]"
              />
              <span className="truncate font-medium">
                {td(
                  'playerSteps.proxyTargetToggleLabel',
                  '指定被代报玩家（可选，留空为仅代报角色信息）',
                  'Specify reported player (optional; leave empty for role-only)',
                )}
              </span>
            </button>
            {selectedTarget && (
              <button
                type="button"
                data-testid="proxy-target-player-clear"
                onClick={() =>
                  dispatch({ type: 'SET_PROXY_TARGET_PLAYER', playerId: null })
                }
                className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {td(
                  'playerSteps.proxyTargetClear',
                  '清空（仅代报角色）',
                  'Clear (role-only)',
                )}
              </button>
            )}
          </div>
          {!proxyTargetExpanded && (
            <p className="border-t border-[var(--line)]/60 px-3 py-1.5 text-[11px] text-[var(--ink-muted)]">
              {selectedTarget
                ? playerOptionLabel(match, selectedTarget, locale)
                : td(
                    'playerSteps.proxyTargetUnset',
                    '未指定（仅代报角色信息）',
                    'None (role-only proxy report)',
                  )}
            </p>
          )}
          {proxyTargetExpanded && (
            <div className="border-t border-[var(--line)]/70 p-2.5">
              <div className="flex flex-wrap gap-1.5">
                {sortedPlayers.map((p) => {
                  const active = state.proxyReport?.targetPlayerId === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`proxy-target-seat-${p.id}`}
                      onClick={() => {
                        dispatch({
                          type: 'SET_PROXY_TARGET_PLAYER',
                          playerId: active ? null : p.id,
                        })
                        if (!active) setProxyTargetExpanded(false)
                      }}
                      className={`min-h-8 rounded-[2px] border px-2 py-1 text-xs touch-manipulation ${
                        active
                          ? 'border-[var(--brass)] bg-[var(--brass)]/15 font-medium text-[#7A5B22]'
                          : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]/60'
                      }`}
                    >
                      {playerOptionLabel(match, p, locale)}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
          <div className="p-3">
            <p className="mb-2 text-xs font-medium text-[var(--ink-muted)]">
              {td(
                'playerSteps.proxyRoleSectionLabel',
                '优先选择要代报的角色',
                'Pick the role to proxy-report',
              )}
            </p>
            {match.script.roles.length > 0 ? (
              <>
                <label className="mb-2.5 block text-xs">
                  <span className="sr-only">{t('playerSteps.searchRolesSr')}</span>
                  <input
                    type="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={t('playerSteps.searchRolesPlaceholder')}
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
                            data-testid={`proxy-role-option-${role.id}`}
                            onClick={() =>
                              dispatch({ type: 'PICK_PROXY_ROLE', role })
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
                      {t('playerSteps.noMatchRole', {
                        query: pending.roleChangeQuery.trim(),
                      })}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-[var(--ink-muted)]">
                {t('playerSteps.emptyScriptRoles')}
              </p>
            )}
          </div>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'player-from-claim-picker',
              })
            }
            className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
          >
            {t('playerSteps.backToActions')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'claim-role-picker') {
    const claimQuickChips = getClaimFactionOrAlignmentChips(locale)
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="border-b border-[var(--line)] bg-[var(--bg-elevated)]/80 p-3">
          <div className="mb-2.5 flex flex-col gap-2">
            <button
              type="button"
              data-testid="claim-direct-learn-btn"
              onClick={() => dispatch({ type: 'OPEN_CLAIM_DIRECT_LEARN' })}
              className="flex min-h-10 w-full items-center justify-between gap-2 rounded-[2px] border border-[var(--crystal)]/55 bg-[var(--crystal)]/[0.08] px-3 py-2 text-left text-xs font-medium text-[var(--crystal)] transition hover:bg-[var(--crystal)]/[0.14] touch-manipulation"
            >
              <span>
                {td(
                  'playerSteps.claimDirectLearnBtn',
                  '【声称】得知 xx（直达结构化得知）',
                  '[Claimed] Learned… (Structured Learn)',
                )}
              </span>
              <span aria-hidden className="text-sm">
                ›
              </span>
            </button>
          </div>
          <p className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
            {td(
              'playerSteps.claimQuickFactionLabel',
              '快速声称角色类型 / 阵营',
              'Quick Claim Type / Alignment',
            )}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {claimQuickChips.map((chip) => (
              <button
                key={chip.kind}
                type="button"
                data-testid={`claim-quick-chip-${chip.kind}`}
                onClick={() =>
                  dispatch({
                    type: 'PICK_CLAIM_FACTION_OR_ALIGNMENT',
                    kind: chip.kind,
                  })
                }
                className={`min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs font-medium transition hover:border-[var(--crystal)] touch-manipulation ${
                  chip.tone === 'good'
                    ? 'text-[var(--good)]'
                    : chip.tone === 'evil'
                      ? 'text-[var(--evil)]'
                      : 'text-[var(--ink)]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
        <div className="p-3">
          {match.script.roles.length > 0 ? (
            <>
              <p className="mb-1.5 text-[11px] text-[var(--ink-muted)]">
                {td(
                  'playerSteps.claimSpecificRoleLabel',
                  '或选择具体剧本角色',
                  'Or pick a specific script role',
                )}
              </p>
              <label className="mb-2.5 block text-xs">
                <span className="sr-only">{t('playerSteps.searchRolesSr')}</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('playerSteps.searchRolesPlaceholder')}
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
                            dispatch({ type: 'PICK_CLAIM_ROLE', role })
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
                    {t('playerSteps.noMatchRole', {
                      query: pending.roleChangeQuery.trim(),
                    })}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {t('playerSteps.emptyScriptClaimHint')}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => dispatch({ type: 'OPEN_CLAIM_CUSTOM' })}
          className="flex min-h-12 w-full items-center px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation border-t border-[var(--line)] bg-[var(--bg-deep)]/40"
        >
          {t('playerSteps.customClaimBtn')}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-claim-picker',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToActions')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'claim-role-custom') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {locale === 'en'
            ? `${actorHeading} ${t('playerSteps.claimVerb')}`
            : `${actorHeading}${t('playerSteps.claimVerb')}`}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('playerSteps.customClaimLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={3}
            autoFocus={shouldAutoFocusInput()}
            portalZIndexClass="z-[70]"
            data-testid="claim-custom-mention-input"
            className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('playerSteps.customClaimPlaceholder')}
            aria-label={t('playerSteps.customClaimAria')}
            value={pending.customClaimText}
            onChange={(val) =>
              dispatch({ type: 'SET_CUSTOM_CLAIM_TEXT', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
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
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'claim-picker-from-custom',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.backToRoleList')}
          </button>
        </div>
      </div>
    )
  }

  if (
    state.proxyReport?.active &&
    state.proxyReport.step === 'followup' &&
    recordPicker === 'claim-role-followup'
  ) {
    const proxySuggestions = proxyAbilityReport?.suggestions ?? []
    const proxyTargetPlayer = state.proxyReport.targetPlayerId
      ? sortedPlayers.find((p) => p.id === state.proxyReport!.targetPlayerId)
      : undefined
    const directLearnShortcuts = [
      {
        id: 'learn-yes-no' as const,
        label: td('playerSteps.proxyLearnYesNo', '是 / 否', 'Yes / No'),
      },
      {
        id: 'learn-number' as const,
        label: td('playerSteps.proxyLearnNumber', '数字', 'Number'),
      },
      {
        id: 'learn-players' as const,
        label: td('playerSteps.proxyLearnPlayers', '玩家', 'Players'),
      },
      {
        id: 'learn-roles' as const,
        label: td('playerSteps.proxyLearnRoles', '角色', 'Roles'),
      },
      {
        id: 'learn-alignment' as const,
        label: td('playerSteps.proxyLearnAlignment', '阵营', 'Alignment'),
      },
      {
        id: 'learn-custom' as const,
        label: td('playerSteps.proxyLearnCustom', '自定义', 'Custom'),
      },
    ]

    return (
      <div data-testid="proxy-role-followup" className="flex flex-col gap-2.5">
        <div className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)]/85 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="rounded border border-[var(--brass)]/50 bg-[var(--brass)]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#7A5B22]">
                {td('playerSteps.proxyFollowUpBadge', '【代报】', '[Proxy]')}
              </span>
              {proxyRoleDef && <RoleChip role={proxyRoleDef} />}
              {proxyTargetPlayer && (
                <span className="truncate text-xs text-[var(--ink-muted)]">
                  · {playerOptionLabel(match, proxyTargetPlayer, locale)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'NAVIGATE_BACK',
                  target: 'proxy-followup-to-picker',
                })
              }
              className="btn-secondary min-h-7 shrink-0 px-2 py-0.5 text-[11px]"
            >
              {td('playerSteps.proxyChangeRoleBtn', '更换角色', 'Change Role')}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-[#7A5B22]">
            {td(
              'playerSteps.proxyIsolationBanner',
              '【代报】隔离模式 · 仅作信息记录，不修改真实状态',
              '[Proxy] Isolated Mode · Logged as info only, never mutates real state',
            )}
          </p>
          {proxyAbilityReport?.abilityText && (
            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {proxyAbilityReport.abilityText}
            </p>
          )}
        </div>

        {proxySuggestions.length > 0 && (
          <section
            data-testid="proxy-followup-suggestions"
            className="overflow-hidden rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)]/65"
          >
            {proxySuggestions.map((s, idx) => (
              <button
                key={`proxy-${proxyRoleDef?.id ?? 'proxy'}-${s.id}`}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'APPLY_PROXY_ABILITY_SUGGESTION',
                    suggestion: s,
                  })
                }
                className={`flex min-h-12 w-full items-center gap-2.5 px-3 py-2 text-left touch-manipulation transition hover:bg-[var(--bg-panel)]/70 ${
                  idx > 0 ? 'border-t border-[var(--line)]/70' : ''
                }`}
              >
                <PlayerActionIcon
                  id={s.icon}
                  className="size-4 shrink-0 text-[#7A5B22]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-[var(--ink)]">
                    {s.label}
                  </span>
                  <span className="block text-[11px] text-[var(--ink-muted)]">
                    {s.hint}
                  </span>
                </span>
                <span className="shrink-0 rounded border border-[var(--brass)]/45 bg-[var(--bg-deep)]/60 px-1.5 py-0.5 text-[10px] text-[#7A5B22]">
                  {td('playerSteps.proxyFollowUpBadge', '【代报】', '[Proxy]')}
                </span>
              </button>
            ))}
          </section>
        )}

        <section className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-2.5">
          <p className="mb-1.5 text-[11px] font-medium text-[var(--ink-muted)]">
            {td(
              'playerSteps.proxyDirectLearnTitle',
              '结构化得知（直达）',
              'Structured Learn (Direct)',
            )}
          </p>
          <div className="grid grid-cols-3 gap-1.5">
            {directLearnShortcuts.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`proxy-learn-${item.id}`}
                onClick={() =>
                  dispatch({
                    type: 'OPEN_PROXY_UNIVERSAL_ACTION',
                    actionId: 'learn',
                    learnOptionId: item.id,
                  })
                }
                className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--brass)] touch-manipulation"
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-3 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 text-xs">
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'OPEN_PROXY_UNIVERSAL_ACTION',
                  actionId: 'choose',
                })
              }
              className="min-h-9 border-r border-[var(--line)] px-2 py-1.5 text-[var(--ink)] hover:bg-[var(--bg-elevated)]"
            >
              {td('playerSteps.proxyChooseGeneric', '代报选择', 'Proxy Choose')}
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'OPEN_PROXY_UNIVERSAL_ACTION',
                  actionId: 'learn',
                })
              }
              className="min-h-9 border-r border-[var(--line)] px-2 py-1.5 text-[var(--ink)] hover:bg-[var(--bg-elevated)]"
            >
              {td('playerSteps.proxyLearnGeneric', '更多得知', 'More Learn')}
            </button>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'OPEN_PROXY_UNIVERSAL_ACTION',
                  actionId: 'custom',
                })
              }
              className="min-h-9 px-2 py-1.5 text-[var(--ink)] hover:bg-[var(--bg-elevated)]"
            >
              {td('playerSteps.proxyCustomGeneric', '代报自定义', 'Proxy Custom')}
            </button>
          </div>
        </section>

        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'proxy-followup-to-picker',
            })
          }
          className="btn-secondary min-h-10 w-full px-2 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('playerSteps.backToRoleList')}
        </button>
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
        <div className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-elevated)]/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--crystal)]">
              {t('playerSteps.claimedRoleDoneBadge')}
              {claimedRole
                ? ` · ${localizeRoleName(claimedRole, locale)}`
                : ''}
            </span>
            <span className="rounded bg-[var(--crystal)]/12 px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
              {t('playerSteps.claimIsolationBadge')}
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
                  {t('modal.saveChanges')}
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
                  {t('playerSteps.claimFollowUpPrompt')}
                </button>
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'COMMIT_RECORD' })}
                  className="btn-secondary min-h-9 w-full px-3 py-1.5 text-xs"
                >
                  {t('playerSteps.commitClaimOnly')}
                </button>
              </div>
            )
          ) : (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
              <span className="text-[11px] text-[var(--good)]">
                {t('playerSteps.claimLoggedNext')}
              </span>
              <button
                type="button"
                onClick={() => dispatch({ type: 'CLOSE_COMPOSER' })}
                className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs"
              >
                {t('playerSteps.doneClose')}
              </button>
            </div>
          )}
        </div>

        <section
          data-testid="claim-followup-suggestions"
          aria-label={t('playerSteps.claimSuggestionsAria')}
          className="overflow-hidden rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-elevated)]/65"
        >
          <div className="border-b border-[var(--line)] px-3 py-2">
            <span className="text-xs font-medium text-[var(--crystal)]">
              {t('playerSteps.claimSuggestionsTitle', {
                role: claimedRole
                  ? localizeRoleName(claimedRole, locale)
                  : t('playerSteps.claimActionFallback'),
              })}
            </span>
            <span className="ml-1.5 text-[11px] text-[var(--ink-muted)]">
              {t('playerSteps.claimIsolationNote')}
            </span>
          </div>
          {claimSuggestions.length > 0 ? (
            <div>
              {claimSuggestions.map((s, idx) => (
                <button
                  key={`claimed-${claimedRole?.id ?? 'claimed'}-${s.id}`}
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
                    {t('playerSteps.claimTag')}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="px-3 py-2.5 text-xs text-[var(--ink-muted)]">
              {t('playerSteps.claimGenericHint')}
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
              {t('playerSteps.claimChooseGeneric')}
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
              {t('playerSteps.claimLearnGeneric')}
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
              {t('playerSteps.claimCustomGeneric')}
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
            {t('playerSteps.viewEditDraft')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'claim-followup-to-picker',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.backToActions')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'gain-ability-picker') {
    return (
      <AbilityChangeStep
        match={match}
        pending={pending}
        sortedPlayers={sortedPlayers}
        groupedScriptRoles={groupedScriptRoles}
        showCauseBanner={showCauseBanner}
        isSinglePlayer={activeSubject?.kind === 'player' && !pending.claimActionMode}
        dispatch={dispatch}
      />
    )
  }

  if (recordPicker === 'gain-ability-custom') {
    const isLoseMode = pending.pendingAbilityMode === 'lose'
    const abilityTargetPlayer =
      pending.pendingAbilityTargetPlayerId
        ? sortedPlayers.find((p) => p.id === pending.pendingAbilityTargetPlayerId)
        : undefined
    const headingName = abilityTargetPlayer
      ? playerOptionLabel(match, abilityTargetPlayer, locale)
      : actorHeading
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {locale === 'en'
            ? `${headingName} ${t(isLoseMode ? 'playerSteps.lostVerb' : 'playerSteps.gainedVerb')}`
            : `${headingName}${t(isLoseMode ? 'playerSteps.lostVerb' : 'playerSteps.gainedVerb')}`}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          {t(isLoseMode ? 'playerSteps.customLoseAbilityLabel' : 'playerSteps.customAbilityLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={2}
            autoFocus={shouldAutoFocusInput()}
            portalZIndexClass="z-[70]"
            data-testid="gain-ability-custom-mention-input"
            className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t(
              isLoseMode
                ? 'playerSteps.customLoseAbilityPlaceholder'
                : 'playerSteps.customAbilityPlaceholder',
            )}
            aria-label={t('playerSteps.customAbilityAria')}
            value={pending.customAbilityText}
            onChange={(val) =>
              dispatch({
                type: 'SET_CUSTOM_ABILITY_TEXT',
                value: val,
              })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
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
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'gain-ability-from-custom',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.backToRoleList')}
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
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {madnessOptions.map((opt, i) => (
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
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'status-from-mad' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToStatusAnomaly')}
        </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'mad-role') {
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {match.script.roles.length > 0 ? (
            <>
              <label className="mb-2.5 block text-xs">
                <span className="sr-only">{t('playerSteps.searchRolesSr')}</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('playerSteps.searchRolesPlaceholder')}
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
                            dispatch({ type: 'PICK_MADNESS_ROLE', role })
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
                    {t('playerSteps.noMatchRole', {
                      query: pending.roleChangeQuery.trim(),
                    })}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {t('playerSteps.emptyScriptMadHint')}
            </p>
          )}
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-substep' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToMadOptions')}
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
          {t('playerSteps.backToMadOptions')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'mad-custom') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <p className="mb-2 text-sm text-[var(--ink)]">
          {locale === 'en'
            ? `${actorHeading} ${t('playerSteps.madVerb')}`
            : `${actorHeading}${t('playerSteps.madVerb')}`}
        </p>
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('playerSteps.customMadLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            rows={2}
            value={pending.customMadText}
            onChange={(val) =>
              dispatch({ type: 'SET_CUSTOM_MAD_TEXT', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
            placeholder={t('playerSteps.customMadPlaceholder')}
            aria-label={t('playerSteps.customMadAria')}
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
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
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'mad-from-custom' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.backToMadOptions')}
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
            {t('playerSteps.rawDraftLabel')}
            <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
              {t('customAndImage.syntaxHint')}
            </span>
            <RoleMentionInput
              autoFocus={shouldAutoFocusInput()}
              className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
              rows={3}
              value={state.text}
              onChange={(val) => dispatch({ type: 'SET_TEXT', text: val })}
              roles={match.script.roles}
              players={activePhasePlayers}
              placeholder={t('playerSteps.rawDraftPlaceholder')}
              aria-label={t('playerSteps.rawDraftAria')}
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div
          className={`grid gap-2 ${
            state.recordStepHistory.length > 0 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {state.recordStepHistory.length > 0 && (
            <button
              type="button"
              data-composer-back="true"
              onClick={() => dispatch({ type: 'UNDO_STEP' })}
              className="btn-secondary min-h-10 px-2 py-1.5 text-xs font-medium"
            >
              {t('customAndImage.backPrev')}
            </button>
          )}
          <button
            type="button"
            onClick={() => dispatch({ type: 'TOGGLE_EDITING_RAW_TEXT' })}
            className="btn-secondary min-h-10 px-2 py-1.5 text-xs"
          >
            {state.editingRawText
              ? t('playerSteps.collapseEdit')
              : t('playerSteps.editRaw')}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TO_HOME', clearDraft: false })}
            className="btn-secondary min-h-10 px-2 py-1.5 text-xs"
          >
            {t('playerSteps.appendMore')}
          </button>
          <button
            type="button"
            onClick={() => dispatch({ type: 'GO_TO_HOME', clearDraft: true })}
            className="btn-secondary min-h-10 px-2 py-1.5 text-xs text-[var(--ink-muted)]"
          >
            {t('playerSteps.clearAndRestart')}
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
    const sep = locale === 'en' ? ' ' : ' '
    const gainedHeaderTag =
      gainedSummaries.length > 0
        ? locale === 'en'
          ? `[${gainedSummaries.map((g) => g.roleName).join(', ')}]`
          : `【${gainedSummaries.map((g) => g.roleName).join(sep)}】`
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
      Boolean(pendingTruthHint) ||
      (!isMultiPlayer &&
        Boolean(pendingPlayerEffectiveRole) &&
        Boolean(onManageCustomQuickActions))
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
            className="rounded-[2px] border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/80 p-2.5 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--accent-soft)]">
                  {t('playerSteps.multiSubjectHeading', {
                    count: activeSubject.memberPlayerIds.length,
                  })}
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
                {t('playerSteps.reselectPlayers')}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] pt-2">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {t('playerSteps.togetherModeLabel')}
              </span>
              {(
                [
                  ['auto', t('playerSteps.togetherAuto')],
                  ['on', t('playerSteps.togetherOn')],
                  ['off', t('playerSteps.togetherOff')],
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
            aria-label={t('playerSteps.suggestionsAria')}
            className="overflow-hidden rounded-[2px] border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/70"
          >
            <div className="border-b border-[var(--line)]/80 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--accent-soft)]">
                  {t('playerSteps.suggestionsTitle')}
                  {pendingPlayerEffectiveRole
                    ? ` · ${localizeRoleName(pendingPlayerEffectiveRole, locale)}`
                    : gainedHeaderTag
                      ? ' · '
                      : ''}
                  {gainedHeaderTag}
                </span>
                <div className="flex items-center gap-1.5">
                  {jinxes.length > 0 && (
                    <span className="rounded border border-[var(--brass)]/45 bg-[rgba(156,122,60,0.1)] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5B22]">
                      {t('playerSteps.jinxCountBadge', { count: jinxes.length })}
                    </span>
                  )}
                  {!isMultiPlayer && onManageCustomQuickActions && (
                    <button
                      type="button"
                      data-testid="manage-custom-quick-actions-btn"
                      onClick={onManageCustomQuickActions}
                      className="inline-flex items-center gap-1 rounded border border-[var(--brass)]/55 bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] font-medium text-[#7A5B22] transition-colors hover:bg-[var(--bg-deep)]/60"
                    >
                      {customQuickActionsCount > 0
                        ? t('playerSteps.manageCustomQuickActionsCount', {
                            count: customQuickActionsCount,
                          })
                        : t('playerSteps.addCustomQuickActions')}
                    </button>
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
                      <span>{t('playerSteps.wikiQuickLookup')}</span>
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
                      title={
                        locale === 'en'
                          ? `[${g.roleName}] ${g.abilityText}`
                          : `【${g.roleName}】${g.abilityText}`
                      }
                    >
                      <span className="font-medium text-[var(--accent-soft)]">
                        {locale === 'en'
                          ? `[${g.roleName}] `
                          : `【${g.roleName}】`}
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
                  <span>{t('playerSteps.impairmentHeading')}</span>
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
                      {t('playerSteps.wikiMechanicsLabel')}
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink)]">
                      {mechanics.howToRun}
                    </p>
                  </div>
                )}
                {mechanics?.reminders && mechanics.reminders.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--crystal)]">
                      {t('playerSteps.wikiRemindersLabel')}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {mechanics.reminders.map((rem) => (
                        <span
                          key={`${rem.label}:${rem.clearAt}`}
                          className="inline-flex items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink)]"
                        >
                          <span className="font-medium">{rem.label}</span>
                          <span className="text-[var(--ink-muted)]">
                            · {clearAtLabel(rem.clearAt)}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {mechanics?.rulesHighlights && mechanics.rulesHighlights.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold text-[var(--crystal)]">
                      {t('playerSteps.wikiTipsLabel')}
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
                      {t('playerSteps.wikiJinxesHeading', {
                        count: jinxes.length,
                      })}
                    </p>
                    <ul className="mt-0.5 space-y-1 text-[11px] leading-relaxed text-[var(--ink)]">
                      {jinxes.map((j) => (
                        <li
                          key={`${j.roleAName}:${j.roleBName}:${j.edition}`}
                          className="rounded border border-[var(--brass)]/35 bg-[var(--bg-elevated)] px-2 py-1"
                        >
                          <span className="font-medium">
                            {j.roleAName} × {j.roleBName}
                            {locale === 'en' ? ': ' : '：'}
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
                      href={
                        locale === 'en' && !/[\u4e00-\u9fff]/.test(wikiEntry.name)
                          ? `https://wiki.bloodontheclocktower.com/${encodeURIComponent(wikiEntry.name.replace(/ /g, '_'))}`
                          : `https://clocktower-wiki.gstonegames.com/index.php?title=${encodeURIComponent(wikiEntry.name)}`
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-medium text-[var(--crystal)] underline-offset-2 hover:underline"
                    >
                      {t('playerSteps.openWikiLink', { name: wikiEntry.name })}
                    </a>
                  </div>
                )}
              </div>
            )}

            <div>
              {primarySuggestions.length === 0 &&
              secondarySuggestions.length === 0 &&
              !impairment?.isImpaired &&
              !wikiEntry &&
              !pendingTruthHint &&
              jinxes.length === 0 ? (
                <p className="px-3 py-2 text-[11px] text-[var(--ink-muted)]">
                  {t('playerSteps.emptyRecommendationsHint')}
                </p>
              ) : null}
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
                    {t('playerSteps.secondarySuggestionsSummary', {
                      count: secondarySuggestions.length,
                    })}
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
            aria-label={t('playerSteps.claimSuggestionsAria')}
            className="overflow-hidden rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-elevated)]/70"
          >
            <div className="border-b border-[var(--line)]/80 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--crystal)]">
                  {t('playerSteps.claimSuggestionsPanelTitle', {
                    role: localizeRoleName(activeClaimedRole, locale),
                  })}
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
                          {localizeRoleName(cr, locale)}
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
                      {t('playerSteps.claimTag')}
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
                {t('playerSteps.claimChooseGeneric')}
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
                {t('playerSteps.claimLearnGeneric')}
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
                {t('playerSteps.claimCustomGeneric')}
              </button>
            </div>
          </section>
        )}
        {(suggestions.length > 0 || (!isMultiPlayer && claimedRoles.length > 0)) && (
          <p className="px-0.5 text-[11px] text-[var(--ink-muted)]">
            {t('playerSteps.allActions')}
          </p>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {playerRecordActions.flatMap((opt, i) => {
            const btn = (
              <button
                key={opt.id}
                type="button"
                data-quick-pick-index={i < 9 ? i + 1 : undefined}
                onClick={() =>
                  dispatch({ type: 'PICK_PLAYER_ACTION', action: opt })
                }
                className="flex min-h-11 items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 px-2.5 py-2 text-left text-xs text-[var(--ink)] transition hover:border-[var(--accent-soft)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] touch-manipulation sm:text-sm"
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
            )
            if (opt.id !== 'claim-role') return [btn]
            const proxyBtn = (
              <button
                key="proxy-report"
                type="button"
                data-testid="player-action-proxy-report"
                onClick={() => dispatch({ type: 'OPEN_PROXY_REPORT' })}
                className="flex min-h-11 items-center gap-2 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-deep)]/45 px-2.5 py-2 text-left text-xs text-[var(--ink)] transition hover:border-[var(--brass)] hover:bg-[var(--bg-elevated)] active:scale-[0.98] touch-manipulation sm:text-sm"
              >
                <svg
                  className="size-4 shrink-0 text-[#7A5B22]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 12h12" />
                  <path d="m12 8 4 4-4 4" />
                  <circle cx="19" cy="12" r="2" />
                </svg>
                <span className="min-w-0 flex-1 truncate">
                  {td('playerSteps.proxyReportAction', '代报信息', 'Proxy Report')}
                </span>
              </button>
            )
            return [btn, proxyBtn]
          })}
        </div>
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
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
              {t('playerSteps.switchToGroupGlobal')}
            </button>
          ) : (
            <button
              type="button"
              data-composer-back="true"
              onClick={() => dispatch({ type: 'SWITCH_TO_ROOT_PICKER' })}
              className="flex min-h-10 w-full items-center justify-center bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
            >
              {t('playerSteps.backToSubjects')}
            </button>
          )}
        </div>
        {state.text.trim() && (
          <button
            type="button"
            onClick={() => dispatch({ type: 'ENTER_READY', openEditor: false })}
            className="min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
          >
            {t('playerSteps.backToCurrentDraft')}
          </button>
        )}
      </div>
    )
  }

  const globalPrimary = scriptGlobalQuickActionReport?.primarySuggestions ?? []
  const globalSecondary = scriptGlobalQuickActionReport?.secondarySuggestions ?? []
  const hasGlobalCard =
    globalPrimary.length > 0 ||
    globalSecondary.length > 0 ||
    Boolean(onManageScriptGlobalQuickActions)

  return (
    <div className="flex flex-col gap-3.5">
      {hasGlobalCard ? (
        <section
          data-testid="script-global-quick-actions-section"
          className="overflow-hidden rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)]/70 bg-[var(--bg-panel)]/70 px-3 py-2">
            <span className="text-xs font-medium text-[var(--ink)]">
              {t('playerSteps.scriptGlobalTitle')}
            </span>
            {onManageScriptGlobalQuickActions ? (
              <button
                type="button"
                data-testid="manage-script-global-quick-actions-btn"
                onClick={onManageScriptGlobalQuickActions}
                className="rounded border border-[var(--brass)]/45 bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)]"
              >
                {scriptGlobalQuickActionsCount > 0
                  ? t('playerSteps.manageCustomQuickActionsCount', {
                      count: scriptGlobalQuickActionsCount,
                    })
                  : t('playerSteps.addCustomQuickActions')}
              </button>
            ) : null}
          </div>
          {globalPrimary.length === 0 && globalSecondary.length === 0 ? (
            <p className="px-3 py-2 text-[11px] text-[var(--ink-muted)]">
              {t('playerSteps.scriptGlobalEmptyHint')}
            </p>
          ) : (
            <>
              {globalPrimary.map((s, idx) => (
                <SuggestionActionRow
                  key={s.id}
                  suggestion={s}
                  hasBorder={idx > 0}
                  showRelevanceReason={false}
                  onSelect={(picked) =>
                    dispatch({
                      type: 'APPLY_SCRIPT_GLOBAL_QUICK_ACTION',
                      suggestion: picked,
                    })
                  }
                />
              ))}
              {globalSecondary.length > 0 ? (
                <div className="border-t border-[var(--line)]/60">
                  <button
                    type="button"
                    data-testid="script-global-secondary-toggle"
                    onClick={() =>
                      setExpandedGlobalSecondary((prev) => !prev)
                    }
                    className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-panel)]/60"
                  >
                    <span>
                      {t('playerSteps.secondarySuggestionsSummary', {
                        count: globalSecondary.length,
                      })}
                    </span>
                    <DisclosureChevronIcon
                      open={expandedGlobalSecondary}
                      motionOn={motionOn}
                      className="size-3.5"
                    />
                  </button>
                  {expandedGlobalSecondary
                    ? globalSecondary.map((s, idx) => (
                        <SuggestionActionRow
                          key={s.id}
                          suggestion={s}
                          hasBorder={idx > 0}
                          showRelevanceReason
                          onSelect={(picked) =>
                            dispatch({
                              type: 'APPLY_SCRIPT_GLOBAL_QUICK_ACTION',
                              suggestion: picked,
                            })
                          }
                        />
                      ))
                    : null}
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      <div>
        <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
          {t('playerSteps.multiPlayerAction')}
        </p>
        <button
          type="button"
          data-testid="open-multi-player-select"
          onClick={() => dispatch({ type: 'OPEN_MULTI_PLAYER_SELECT' })}
          className="flex min-h-12 w-full items-center justify-between gap-2 rounded-[2px] border border-[var(--accent-soft)]/45 bg-[var(--bg-elevated)] px-3 py-2 text-left touch-manipulation hover:border-[var(--accent-soft)]"
        >
          <span className="min-w-0">
            <span className="block text-sm font-medium text-[var(--ink)]">
              {t('playerSteps.multiPlayerCardTitle')}
            </span>
            <span className="block text-[11px] text-[var(--ink-muted)]">
              {t('playerSteps.multiPlayerCardDesc')}
            </span>
          </span>
          <span aria-hidden className="shrink-0 text-xs text-[var(--accent-soft)]">
            ›
          </span>
        </button>
      </div>

      <div>
        <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
          {t('playerSteps.groupOrStoryteller')}
        </p>
        <div className="grid grid-cols-2 gap-2">
          {groupEntityOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() =>
                dispatch({ type: 'OPEN_GROUP_PICKER', groupId: opt.id })
              }
              className={`min-h-11 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-2 text-sm touch-manipulation ${toneClass(opt.tone)}`}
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
        <p className="mb-1.5 text-xs text-[var(--ink-muted)]">
          {t('playerSteps.globalFeatures')}
        </p>
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
          {globalRecordActions.map((action, i) => (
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
          className="min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('playerSteps.backToCurrentDraft')}
        </button>
      )}
    </div>
  )
}
