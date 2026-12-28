import { useState, type Dispatch } from 'react'
import type { CustomAwardDef, Match, RoleDef } from '@/domain'
import type { AbilitySuggestion } from '@/lib/abilitySuggestions'
import {
  AWARD_TONE_PALETTE,
  MAX_AWARD_NOTE_LENGTH,
} from '@/lib/customAwards'
import { playerMentionToken, resolvePlayerMentionColor } from '@/lib/customTextCompose'
import { useCustomAwards } from '../../hooks/useCustomAwards'
import { AwardBadgeIcon } from '../AwardBadgeIcon'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import {
  previewCustomAlignmentColor,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'
import { normalizeCustomAlignmentLabel } from '@/lib/customTextCompose'
import { localizeRoleName } from '@/lib/roleLocalization'
import { shouldAutoFocusRoleSearch } from '@/lib/roleAssignFlow'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import type { StorytellerAbilityContext } from '../../hooks/useRecordComposer'
import { getFactionLabel } from '../../lib/factionColor'
import { DisclosureChevronIcon } from '../DraftingIcons'
import { getFieldStatsReportOptions } from '../../lib/fieldStatsReport'
import {
  composeGrantAwardLogText,
  composeGroupSubActionSnippet,
  getAnnounceWinnerOptions,
  getGroupEntity,
  getGroupSubActions,
  getStorytellerActionCategories,
  groupEntitySelectValue,
  isPlayerGroupId,
  type GroupEntityId,
  type GroupSubAction,
  type GroupSubActionIconId,
} from '../../lib/groupRecordActions'
import {
  getPlayerRecordActions,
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
import { CopperLockIcon } from '../auth/FeatureUnlockGate'
import { CompactSeatGrid } from './CompactSeatGrid'

interface Props {
  match: Match
  timeline: PlayerTimeline
  liveStatusSync: PlayerStatusSyncResult
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  showQuickDigits?: boolean
  groupQuickActionReport?: {
    primarySuggestions: AbilitySuggestion[]
    secondarySuggestions: AbilitySuggestion[]
  }
  groupQuickActionsCount?: number
  storytellerAbilityContext?: StorytellerAbilityContext | null
  onManageGroupQuickActions?: (groupId: GroupEntityId) => void
  onOpenAwardsModal?: () => void
  awardsLocked?: boolean
  onAwardsLockedClick?: () => void
}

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

function GroupCustomQuickActionsSection({
  groupId,
  report,
  count,
  onManage,
  onPick,
}: {
  groupId: GroupEntityId
  report?: {
    primarySuggestions: AbilitySuggestion[]
    secondarySuggestions: AbilitySuggestion[]
  }
  count: number
  onManage?: (groupId: GroupEntityId) => void
  onPick: (suggestion: AbilitySuggestion) => void
}) {
  const { t } = useLocale('composer')
  const motionOn = useMotionEnabled()
  const [expandedSecondary, setExpandedSecondary] = useState(false)
  const primary = report?.primarySuggestions ?? []
  const secondary = report?.secondarySuggestions ?? []
  if (count === 0 && !onManage) return null

  return (
    <section
      data-testid={`group-quick-actions-section-${groupId}`}
      className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--brass)]/40 bg-[var(--bg-elevated)]/70 p-2"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--ink)]">
          <span>{t('groupSteps.customQuickTitle')}</span>
          {count > 0 ? (
            <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)] px-1 text-[10px] font-medium text-[var(--brass)] tabular-nums">
              {count}
            </span>
          ) : null}
        </span>
        {onManage ? (
          <button
            type="button"
            data-testid="manage-group-quick-actions-btn"
            onClick={() => onManage(groupId)}
            className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
          >
            {count > 0
              ? t('groupSteps.manageQuickActions')
              : t('groupSteps.configureQuickActions')}
          </button>
        ) : null}
      </div>

      {primary.length === 0 && secondary.length === 0 ? (
        <p className="px-0.5 text-[11px] text-[var(--ink-muted)]">
          {groupId === 'storyteller'
            ? t('groupSteps.storytellerQuickEmpty')
            : t('groupSteps.groupQuickEmpty')}
        </p>
      ) : (
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/70">
          {primary.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              data-testid={`group-quick-action-item-${s.id}`}
              onClick={() => onPick(s)}
              className={`flex min-h-10 w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-elevated)] touch-manipulation ${
                idx > 0 ? 'border-t border-[var(--line)]/70' : ''
              }`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-[var(--ink)]">
                  {s.label}
                </span>
                {s.hint ? (
                  <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                    {s.hint}
                  </span>
                ) : null}
              </span>
              {s.badge ? (
                <span className="shrink-0 rounded-[2px] border border-[var(--brass)]/40 bg-[var(--bg-deep)]/55 px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                  {s.badge}
                </span>
              ) : null}
            </button>
          ))}
          {secondary.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => setExpandedSecondary((v) => !v)}
                className={`flex min-h-8 w-full items-center justify-between gap-2 px-2.5 py-1 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-elevated)] ${
                  primary.length > 0 ? 'border-t border-[var(--line)]/70' : ''
                }`}
              >
                <span>
                  {t('groupSteps.otherPhaseQuickCount', { count: secondary.length })}
                </span>
                <DisclosureChevronIcon
                  open={expandedSecondary}
                  motionOn={motionOn}
                  className="size-3.5"
                />
              </button>
              {expandedSecondary
                ? secondary.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onPick(s)}
                      className="flex min-h-10 w-full items-center justify-between gap-2 border-t border-[var(--line)]/70 px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-elevated)] touch-manipulation"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs text-[var(--ink)]">
                          {s.label}
                        </span>
                        {s.hint ? (
                          <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                            {s.hint}
                          </span>
                        ) : null}
                      </span>
                      {s.badge ? (
                        <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/50 px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {s.badge}
                        </span>
                      ) : null}
                    </button>
                  ))
                : null}
            </>
          ) : null}
        </div>
      )}
    </section>
  )
}

function GroupSubActionIcon({
  id,
  className = 'size-4 shrink-0 text-[var(--ink-muted)]',
}: {
  id?: GroupSubActionIconId
  className?: string
}) {
  const paths = (() => {
    switch (id) {
      case 'bluffs':
        return (
          <>
            <rect x="2.5" y="3.5" width="7" height="9.5" rx="1" />
            <path d="M6.5 2.5h5a1 1 0 0 1 1 1v7.5" />
          </>
        )
      case 'minions':
        return (
          <>
            <circle cx="5.5" cy="5.5" r="2" />
            <circle cx="11" cy="6" r="1.7" />
            <path d="M2.2 13a3.5 3.5 0 0 1 6.6 0M9 13a2.8 2.8 0 0 1 4.8 0" />
          </>
        )
      case 'reveal-player':
        return (
          <>
            <circle cx="6.2" cy="5.2" r="2.2" />
            <path d="M2.2 12.8a4 4 0 0 1 8 0" />
            <path d="M11.2 6h2.8M11.2 9h2.2" />
          </>
        )
      case 'reveal-role':
      case 'learn':
        return (
          <>
            <path d="M2 8s2.4-4 6-4 6 4 6 4-2.4 4-6 4-6-4-6-4Z" />
            <circle cx="8" cy="8" r="1.6" />
          </>
        )
      case 'execute':
        return (
          <>
            <path d="M3 13h10M4.5 13V4.5h7V13M8 4.5v3.8" />
            <circle cx="8" cy="9.7" r="1.2" />
          </>
        )
      case 'death':
        return (
          <>
            <path d="M4.5 2.5h7v11L8 11.2 4.5 13.5Z" />
            <path d="M6.5 6.5h3" />
          </>
        )
      case 'revive':
        return (
          <>
            <path d="M8 13V3.5M4.5 7 8 3.5 11.5 7" />
            <path d="M3.5 13h9" />
          </>
        )
      case 'mad':
        return (
          <>
            <path d="M8 2.2v1.6M3.8 4l1.1 1.1M12.2 4l-1.1 1.1" />
            <circle cx="8" cy="9" r="3.4" />
            <path d="M6.5 9.2c.6-.8 2.4-.8 3 0" />
          </>
        )
      case 'poison':
        return (
          <>
            <path d="M8 2.5C6.2 5 4.2 7.2 4.2 9.6a3.8 3.8 0 0 0 7.6 0C11.8 7.2 9.8 5 8 2.5Z" />
            <path d="M6.8 9.8c0 .8.6 1.4 1.4 1.4" />
          </>
        )
      case 'drunk':
        return (
          <>
            <path d="M4.5 3h7l-.8 4.2a2.8 2.8 0 0 1-5.4 0L4.5 3Z" />
            <path d="M8 9.9v3.1M5.5 13h5" />
          </>
        )
      case 'cleanse':
        return (
          <>
            <path d="M8 2.5 9.4 6.2 13.2 7.5 9.4 8.8 8 12.5 6.6 8.8 2.8 7.5 6.6 6.2Z" />
          </>
        )
      case 'choose':
        return (
          <>
            <circle cx="8" cy="8" r="4.8" />
            <circle cx="8" cy="8" r="1.4" />
          </>
        )
      case 'add-role':
        return (
          <>
            <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
            <path d="M8 5.2v5.6M5.2 8h5.6" />
          </>
        )
      case 'remove-role':
        return (
          <>
            <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
            <path d="M5.2 8h5.6" />
          </>
        )
      case 'pretend':
        return (
          <>
            <path d="M3 4.5c0-.6.5-1 1-1h8c.5 0 1 .4 1 1v3.3c0 2.7-2.2 4.7-5 5.2-2.8-.5-5-2.5-5-5.2V4.5Z" />
            <path d="M5.6 7.4h1.4M9 7.4h1.4" />
          </>
        )
      case 'exile':
        return (
          <>
            <path d="M9.5 3.2H4a1 1 0 0 0-1 1v7.6a1 1 0 0 0 1 1h5.5" />
            <path d="M7.5 8h6M11.2 5.6 13.6 8l-2.4 2.4" />
          </>
        )
      case 'babysit':
        return (
          <>
            <circle cx="8" cy="7.5" r="3.5" />
            <path d="M6.2 4.4 5 2.5M9.8 4.4 11 2.5M6.5 11v2M9.5 11v2" />
          </>
        )
      case 'recognize':
        return (
          <>
            <circle cx="5.5" cy="8" r="3" />
            <circle cx="10.5" cy="8" r="3" />
          </>
        )
      case 'award':
        return (
          <>
            <circle cx="8" cy="6.25" r="3.5" />
            <path d="M5.75 9.3 4.75 13.75 8 12.1l3.25 1.65-1-4.45" />
          </>
        )
      case 'use-ability':
        return (
          <>
            <path d="M8 2.2 9.2 6.1 13.1 7.3 9.2 8.5 8 12.4 6.8 8.5 2.9 7.3 6.8 6.1Z" />
            <path d="M12.3 2.5v2M11.3 3.5h2" />
          </>
        )
      case 'custom':
      default:
        return (
          <>
            <path d="m11.3 2.7 2 2-7.5 7.5-2.6.6.6-2.6 7.5-7.5Z" />
          </>
        )
    }
  })()

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths}
    </svg>
  )
}

function StorytellerRecipientBar({
  recipient,
  sortedPlayers,
  showSeatNumbers,
  onChange,
}: {
  recipient: string | null
  sortedPlayers: readonly EffectivePlayer[]
  showSeatNumbers: boolean
  onChange: (next: string | null) => void
}) {
  const { t } = useLocale('composer')
  const presets: { label: string; value: string | null }[] = [
    { label: t('groupSteps.recipientGeneric'), value: null },
    {
      label: t('groupSteps.recipientDemons'),
      value: groupEntitySelectValue('demons'),
    },
    {
      label: t('groupSteps.recipientMinions'),
      value: groupEntitySelectValue('minions'),
    },
    {
      label: t('groupSteps.recipientAll'),
      value: groupEntitySelectValue('all-players'),
    },
  ]
  const isPreset = presets.some((p) => p.value === recipient)
  const specificPlayerValue = recipient && !isPreset ? recipient : ''

  return (
    <div
      data-testid="st-recipient-bar"
      className="flex flex-wrap items-center gap-1 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-elevated)]/75 px-2 py-1.5 text-[11px]"
    >
      <span className="mr-0.5 shrink-0 font-medium text-[var(--ink-muted)]">
        {t('groupSteps.recipientLabel')}
      </span>
      {presets.map((preset) => {
        const active = recipient === preset.value
        return (
          <button
            key={preset.label}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(preset.value)}
            className={`rounded border px-2 py-0.5 transition touch-manipulation ${
              active
                ? 'border-[var(--accent)] bg-[var(--accent)]/[0.1] font-medium text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {preset.label}
          </button>
        )
      })}
      {sortedPlayers.length > 0 && (
        <select
          aria-label={t('groupSteps.recipientAria')}
          data-testid="st-recipient-player-select"
          value={specificPlayerValue}
          onChange={(e) => onChange(e.target.value || null)}
          className={`max-w-[9.5rem] rounded border px-1.5 py-0.5 text-[11px] transition focus:outline-none ${
            specificPlayerValue
              ? 'border-[var(--accent)] bg-[var(--accent)]/[0.08] font-medium text-[var(--accent)]'
              : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
          }`}
        >
          <option value="">{t('groupSteps.pickSeatOption')}</option>
          {sortedPlayers.map((p) => (
            <option key={p.id} value={p.id}>
              {showSeatNumbers ? `${p.seatIndex + 1}.${p.name}` : p.name}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

function GroupActionCard({
  action,
  quickIndex,
  showQuickDigits,
  locked = false,
  onPick,
}: {
  action: GroupSubAction
  quickIndex?: number
  showQuickDigits: boolean
  locked?: boolean
  onPick: () => void
}) {
  const toneBorder =
    action.statusEffect === 'dead'
      ? 'hover:border-[var(--accent)]'
      : 'hover:border-[var(--accent-soft)]'
  return (
    <button
      type="button"
      data-testid={`group-action-${action.id}`}
      data-quick-pick-index={
        quickIndex !== undefined && quickIndex <= 9 ? quickIndex : undefined
      }
      onClick={onPick}
      className={`flex min-h-12 items-start gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 px-2.5 py-2 text-left transition ${toneBorder} hover:bg-[var(--bg-elevated)] active:scale-[0.98] touch-manipulation`}
    >
      <GroupSubActionIcon
        id={action.icon}
        className={`mt-0.5 size-4 shrink-0 ${
          action.statusEffect === 'dead'
            ? 'text-[var(--accent)]'
            : action.statusEffect === 'alive'
              ? 'text-[var(--good)]'
              : action.category === 'inform'
                ? 'text-[var(--crystal)]'
                : 'text-[var(--ink-muted)]'
        }`}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-[var(--ink)] sm:text-[13px]">
          {action.label}
        </span>
        {action.hint && (
          <span className="mt-0.5 block truncate text-[10px] leading-tight text-[var(--ink-muted)]">
            {action.hint}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1 self-center">
        {locked ? (
          <CopperLockIcon className="size-3 text-[var(--brass)] opacity-75" />
        ) : action.kind === 'sub-menu' ? (
          <span aria-hidden className="text-xs text-[var(--ink-muted)]">
            ›
          </span>
        ) : null}
        {!locked && showQuickDigits && quickIndex !== undefined && quickIndex <= 9 && (
          <kbd className="hidden rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
            {quickIndex}
          </kbd>
        )}
      </span>
    </button>
  )
}

function GroupAwardPickerStep({
  match,
  activePhasePlayers,
  liveStatusSync,
  endWithPeriod,
  showQuickDigits,
  dispatch,
  onOpenAwardsModal,
}: {
  match: Match
  activePhasePlayers: readonly EffectivePlayer[]
  liveStatusSync: PlayerStatusSyncResult
  endWithPeriod: boolean
  showQuickDigits: boolean
  dispatch: Dispatch<RecordComposerAction>
  onOpenAwardsModal?: () => void
}) {
  const { locale, t } = useLocale()
  const { awards } = useCustomAwards()
  const [selectedAwardId, setSelectedAwardId] = useState<string>(
    () => awards[0]?.id ?? '',
  )
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>('')
  const [note, setNote] = useState('')

  const selectedAward: CustomAwardDef | undefined =
    awards.find((a) => a.id === selectedAwardId) ?? awards[0]

  const previewText =
    selectedAward && selectedPlayerId
      ? `${composeGrantAwardLogText(
          {
            awardName: selectedAward.name,
            awardTone: selectedAward.tone,
            playerToken: playerMentionToken(selectedPlayerId),
            note,
          },
          locale,
        )}${endWithPeriod ? (locale === 'en' ? '.' : '。') : ''}`
      : ''

  if (awards.length === 0) {
    return (
      <div className="space-y-2.5">
        <p className="rounded-[2px] border border-dashed border-[var(--brass)]/55 bg-[var(--bg-panel)]/70 px-3 py-3 text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('editor:awards.grantEmptyHint')}
        </p>
        <div className="flex flex-wrap gap-2">
          {onOpenAwardsModal ? (
            <button
              type="button"
              data-testid="group-award-open-manage-btn"
              onClick={onOpenAwardsModal}
              className="btn-primary min-h-9 flex-1 px-3 text-xs"
            >
              {t('editor:awards.grantOpenManage')}
            </button>
          ) : null}
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'group-from-award' })
            }
            className="btn-secondary min-h-9 px-3 text-xs text-[var(--ink-muted)]"
          >
            {t('composer:groupSteps.backToEntity', {
              label: getGroupEntity('storyteller', locale).label,
            })}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3" data-testid="group-award-picker-step">
      <div>
        <p className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
          {t('editor:awards.grantPickAward')}
        </p>
        <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
          {awards.map((award) => {
            const style = AWARD_TONE_PALETTE[award.tone]
            const active = selectedAward?.id === award.id
            return (
              <button
                key={award.id}
                type="button"
                aria-pressed={active}
                data-testid={`group-award-option-${award.id}`}
                onClick={() => setSelectedAwardId(award.id)}
                className={`flex flex-col items-start gap-0.5 rounded-[2px] border px-2.5 py-2 text-left transition-colors touch-manipulation ${
                  active
                    ? 'font-semibold'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)] hover:border-[var(--brass)]/65'
                }`}
                style={
                  active
                    ? {
                        borderColor: style.bar,
                        backgroundColor: style.bg,
                        color: style.ink,
                      }
                    : undefined
                }
              >
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: style.ink }}
                >
                  <AwardBadgeIcon icon={award.icon} size={14} />
                  <span>{award.name}</span>
                </span>
                {award.description ? (
                  <span className="line-clamp-1 text-[11px] font-normal text-[var(--ink-muted)]">
                    {award.description}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-[var(--ink-muted)]">
          {t('editor:awards.grantPickPlayer')}
        </p>
        <CompactSeatGrid
          match={match}
          players={activePhasePlayers}
          liveStatusSync={liveStatusSync}
          selectedIds={selectedPlayerId ? [selectedPlayerId] : []}
          showQuickDigits={showQuickDigits}
          onSelect={(player) => setSelectedPlayerId(player.id)}
        />
      </div>

      <label className="flex flex-col gap-1 text-xs">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:awards.noteLabel')}
        </span>
        <input
          type="text"
          maxLength={MAX_AWARD_NOTE_LENGTH}
          data-testid="group-award-note-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('editor:awards.grantNotePlaceholder')}
          className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
      </label>

      {previewText ? (
        <div className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/70 px-2.5 py-1.5 text-xs leading-relaxed">
          <EventLogText
            text={previewText}
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!selectedAward || !selectedPlayerId}
          data-testid="group-award-submit-btn"
          onClick={() => {
            if (!selectedAward || !selectedPlayerId) return
            dispatch({
              type: 'COMMIT_GROUP_AWARD_GRANT',
              award: selectedAward,
              playerId: selectedPlayerId,
              note,
            })
          }}
          className="btn-primary min-h-10 flex-1 px-3 py-2 text-xs disabled:opacity-50"
        >
          {t('editor:awards.grantSubmit')}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'group-from-award' })
          }
          className="btn-secondary min-h-10 px-3 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('composer:groupSteps.backToEntity', {
            label: getGroupEntity('storyteller', locale).label,
          })}
        </button>
      </div>
    </div>
  )
}

function StorytellerUseRoleAbilityStep({
  context,
  match,
  activePhasePlayers,
  isEditing,
  dispatch,
}: {
  context: StorytellerAbilityContext
  match: Match
  activePhasePlayers: readonly EffectivePlayer[]
  isEditing: boolean
  dispatch: Dispatch<RecordComposerAction>
}) {
  const { locale, t } = useLocale('composer')
  const motionOn = useMotionEnabled()
  const [expandedSecondary, setExpandedSecondary] = useState(false)
  const { role, report } = context
  const primary = report.primarySuggestions ?? []
  const secondary = report.secondarySuggestions ?? []
  const directSnippet = composeGroupSubActionSnippet(
    {
      groupId: 'storyteller',
      actionId: 'st-use-role-ability',
      roleMention: `@${localizeRoleName(role, locale)}`,
    },
    locale,
  )
  const chooseAction = getPlayerRecordActions(locale).find((a) => a.id === 'choose')
  const learnAction = getPlayerRecordActions(locale).find((a) => a.id === 'learn')

  return (
    <div
      data-testid="storyteller-use-role-ability-step"
      className="flex flex-col gap-2.5"
    >
      {/* Selected role header */}
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/80 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <RoleChip role={role} />
          </div>
          <button
            type="button"
            data-testid="storyteller-ability-change-role-btn"
            onClick={() =>
              dispatch({
                type: 'NAVIGATE_BACK',
                target: 'group-storyteller-ability-change-role',
              })
            }
            className="btn-secondary shrink-0 px-2 py-1 text-[11px] text-[var(--ink-muted)]"
          >
            {t('groupSteps.storytellerAbilityChangeRole')}
          </button>
        </div>
        {report.abilityText ? (
          <p
            className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-[var(--ink-muted)]"
            title={report.abilityText}
          >
            {report.abilityText}
          </p>
        ) : null}
      </div>

      {/* Direct log card */}
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 p-2.5">
        <p className="text-[11px] font-medium text-[var(--ink-muted)]">
          {t('groupSteps.storytellerAbilityDirectTitle')}
        </p>
        <div className="mt-1 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)] px-2 py-1.5 text-xs text-[var(--ink)]">
          <EventLogText
            text={directSnippet}
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </div>
        <button
          type="button"
          data-testid="storyteller-ability-commit-direct-btn"
          onClick={() =>
            dispatch({
              type: 'CONFIRM_STORYTELLER_USE_ROLE_ABILITY',
              commitDirectly: true,
            })
          }
          className="btn-primary mt-2 min-h-10 w-full px-3 py-2 text-sm"
        >
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <button
          type="button"
          data-testid="storyteller-ability-append-direct-btn"
          onClick={() =>
            dispatch({
              type: 'CONFIRM_STORYTELLER_USE_ROLE_ABILITY',
              commitDirectly: false,
            })
          }
          className="btn-secondary mt-1.5 min-h-9 w-full px-3 py-1.5 text-xs"
        >
          {t('modal.addToDraftContinue')}
        </button>
      </div>

      {/* Role quick-action suggestions */}
      {primary.length > 0 || secondary.length > 0 ? (
        <section
          data-testid="storyteller-ability-suggestions"
          className="overflow-hidden rounded-[2px] border border-[var(--accent-soft)]/40 bg-[var(--bg-elevated)]/70"
        >
          <div className="border-b border-[var(--line)]/75 px-3 py-1.5 text-[11px] font-semibold text-[var(--accent-soft)]">
            {t('groupSteps.storytellerAbilitySuggestionsTitle')}
          </div>
          <div>
            {primary.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                data-testid={`storyteller-ability-suggestion-${s.id}`}
                onClick={() =>
                  dispatch({
                    type: 'APPLY_ABILITY_SUGGESTION',
                    suggestion: s,
                  })
                }
                className={`flex min-h-10 w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-deep)]/50 touch-manipulation ${
                  idx > 0 ? 'border-t border-[var(--line)]/70' : ''
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-[var(--ink)]">
                    {s.label}
                  </span>
                  {s.hint ? (
                    <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                      {s.hint}
                    </span>
                  ) : null}
                </span>
                {s.badge ? (
                  <span className="shrink-0 rounded-[2px] border border-[var(--brass)]/40 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                    {s.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          {secondary.length > 0 ? (
            <div className="border-t border-[var(--line)]/70">
              <button
                type="button"
                aria-expanded={expandedSecondary}
                onClick={() => setExpandedSecondary((v) => !v)}
                className="flex min-h-8 w-full items-center justify-between px-3 py-1 text-[11px] text-[var(--ink-muted)] hover:bg-[var(--bg-panel)]"
              >
                <span>
                  {t('groupSteps.otherPhaseQuickCount', { count: secondary.length })}
                </span>
                <DisclosureChevronIcon
                  open={expandedSecondary}
                  motionOn={motionOn}
                  className="size-3.5"
                />
              </button>
              {expandedSecondary
                ? secondary.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        dispatch({
                          type: 'APPLY_ABILITY_SUGGESTION',
                          suggestion: s,
                        })
                      }
                      className="flex min-h-10 w-full items-center justify-between gap-2 border-t border-[var(--line)]/70 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-deep)]/50 touch-manipulation"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs text-[var(--ink)]">
                          {s.label}
                        </span>
                        {s.hint ? (
                          <span className="block truncate text-[10px] text-[var(--ink-muted)]">
                            {s.hint}
                          </span>
                        ) : null}
                      </span>
                      {s.badge ? (
                        <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {s.badge}
                        </span>
                      ) : null}
                    </button>
                  ))
                : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Generic action shortcuts */}
      <section className="flex flex-col gap-1.5">
        <span className="px-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
          {t('groupSteps.storytellerAbilityGenericTitle')}
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {chooseAction ? (
            <button
              type="button"
              data-testid="storyteller-ability-choose-btn"
              onClick={() =>
                dispatch({ type: 'PICK_PLAYER_ACTION', action: chooseAction })
              }
              className="flex min-h-10 items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-left text-xs text-[var(--ink)] transition-colors hover:border-[var(--brass)] touch-manipulation"
            >
              <PlayerActionIcon
                id="choose"
                className="size-3.5 shrink-0 text-[var(--ink-muted)]"
              />
              <span className="truncate">
                {t('groupSteps.storytellerAbilityChoose')}
              </span>
            </button>
          ) : null}
          {learnAction ? (
            <button
              type="button"
              data-testid="storyteller-ability-learn-btn"
              onClick={() =>
                dispatch({ type: 'PICK_PLAYER_ACTION', action: learnAction })
              }
              className="flex min-h-10 items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-left text-xs text-[var(--ink)] transition-colors hover:border-[var(--brass)] touch-manipulation"
            >
              <PlayerActionIcon
                id="learn"
                className="size-3.5 shrink-0 text-[var(--ink-muted)]"
              />
              <span className="truncate">
                {t('groupSteps.storytellerAbilityLearn')}
              </span>
            </button>
          ) : null}
        </div>
        <button
          type="button"
          data-testid="storyteller-ability-custom-btn"
          onClick={() => {
            const customAction = getGroupSubActions('storyteller', locale).find(
              (a) => a.id === 'st-custom',
            )
            if (customAction) {
              dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: customAction })
            }
          }}
          className="flex min-h-9 w-full items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 px-2.5 py-1.5 text-left text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
        >
          <GroupSubActionIcon id="custom" className="size-3.5 shrink-0" />
          <span>{t('groupSteps.storytellerAbilityCustom')}</span>
        </button>
      </section>

      <button
        type="button"
        data-composer-back="true"
        onClick={() =>
          dispatch({
            type: 'NAVIGATE_BACK',
            target: 'group-from-storyteller-ability',
          })
        }
        className="btn-secondary min-h-10 w-full px-3 py-2 text-xs text-[var(--ink-muted)]"
      >
        {t('groupSteps.storytellerAbilityBack')}
      </button>
    </div>
  )
}

export function RecordGroupSteps({
  match,
  timeline,
  liveStatusSync,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
  showQuickDigits = false,
  groupQuickActionReport,
  groupQuickActionsCount = 0,
  storytellerAbilityContext = null,
  onManageGroupQuickActions,
  onOpenAwardsModal,
  awardsLocked = false,
  onAwardsLockedClick,
}: Props) {
  const { locale, t } = useLocale('composer')
  const { pending, recordPicker } = state
  const isEditing = Boolean(state.session?.editingEventId)
  const pendingGroup = pending.pendingGroupId
    ? getGroupEntity(pending.pendingGroupId, locale)
    : undefined
  const groupActions = pending.pendingGroupId
    ? getGroupSubActions(pending.pendingGroupId, locale)
    : []
  const pendingGroupParentAction =
    pending.pendingGroupId && pending.pendingGroupParentActionId
      ? groupActions.find((a) => a.id === pending.pendingGroupParentActionId)
      : undefined
  const pendingGroupAction = findActiveGroupSubAction(
    pending.pendingGroupId,
    pending.pendingGroupActionId,
    locale,
  )
  const storytellerCategories = getStorytellerActionCategories(locale)
  const playerRecordActions = getPlayerRecordActions(locale)
  const announceWinnerOptions = getAnnounceWinnerOptions(locale)
  const fieldStatsOptions = getFieldStatsReportOptions(locale)

  const handleRecipientChange = (recipient: string | null) => {
    dispatch({ type: 'SET_GROUP_RECIPIENT', recipient })
  }

  const showRecipientInSubStep = Boolean(
    pendingGroup?.id === 'storyteller' && pendingGroupAction?.supportsRecipient,
  )

  if (recordPicker === 'group-menu' && pendingGroup) {
    if (pendingGroup.id === 'storyteller') {
      const allActions = getGroupSubActions('storyteller', locale)
      const quickIndexById = new Map<string, number>()
      for (const category of storytellerCategories) {
        if (category.id === 'custom') continue
        for (const opt of allActions) {
          if (opt.category === category.id) {
            quickIndexById.set(opt.id, quickIndexById.size + 1)
          }
        }
      }

      return (
        <div className="flex flex-col gap-3">
          <GroupCustomQuickActionsSection
            groupId="storyteller"
            report={groupQuickActionReport}
            count={groupQuickActionsCount}
            onManage={onManageGroupQuickActions}
            onPick={(suggestion) =>
              dispatch({
                type: 'APPLY_GROUP_QUICK_ACTION',
                groupId: 'storyteller',
                suggestion,
              })
            }
          />
          {storytellerCategories.map((category) => {
            const items = allActions.filter((a) => a.category === category.id)
            if (items.length === 0) return null

            if (category.id === 'custom') {
              const customAction = items[0]!
              return (
                <button
                  key={customAction.id}
                  type="button"
                  data-testid={`group-action-${customAction.id}`}
                  onClick={() =>
                    dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: customAction })
                  }
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 px-3 py-2 text-left transition hover:border-[var(--accent-soft)] hover:bg-[var(--bg-elevated)] touch-manipulation"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GroupSubActionIcon id={customAction.icon} />
                    <span className="text-xs font-medium text-[var(--ink)] sm:text-sm">
                      {customAction.label}
                    </span>
                    {customAction.hint && (
                      <span className="hidden truncate text-[11px] text-[var(--ink-muted)] sm:inline">
                        · {customAction.hint}
                      </span>
                    )}
                  </span>
                  <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                    ›
                  </span>
                </button>
              )
            }

            return (
              <section key={category.id} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2 px-0.5">
                  <span className="text-xs font-semibold text-[var(--ink)]">
                    {category.label}
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {category.description}
                  </span>
                </div>

                {category.id === 'inform' && (
                  <StorytellerRecipientBar
                    recipient={pending.pendingGroupRecipient}
                    sortedPlayers={sortedPlayers}
                    showSeatNumbers={match.settings.showSeatNumbers}
                    onChange={handleRecipientChange}
                  />
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  {items.map((opt) => {
                    const isAwardLocked =
                      awardsLocked && opt.kind === 'grant-award'
                    return (
                      <GroupActionCard
                        key={opt.id}
                        action={opt}
                        quickIndex={quickIndexById.get(opt.id)}
                        showQuickDigits={showQuickDigits}
                        locked={isAwardLocked}
                        onPick={() => {
                          if (isAwardLocked) {
                            onAwardsLockedClick?.()
                            return
                          }
                          dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: opt })
                        }}
                      />
                    )
                  })}
                </div>
              </section>
            )
          })}

          <button
            type="button"
            data-composer-back="true"
            onClick={() => dispatch({ type: 'SWITCH_TO_ROOT_PICKER' })}
            className="btn-secondary min-h-10 w-full px-3 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('groupSteps.backToSubjects')}
          </button>
        </div>
      )
    }

    const showMembersHeader = isPlayerGroupId(pendingGroup.id)
    const groupSpecificActions = showMembersHeader
      ? groupActions.filter((a) => a.kind !== 'custom-composer')
      : groupActions

    return (
      <div className="flex flex-col gap-3">
        <GroupCustomQuickActionsSection
          groupId={pendingGroup.id}
          report={groupQuickActionReport}
          count={groupQuickActionsCount}
          onManage={onManageGroupQuickActions}
          onPick={(suggestion) =>
            dispatch({
              type: 'APPLY_GROUP_QUICK_ACTION',
              groupId: pendingGroup.id,
              suggestion,
            })
          }
        />
        {showMembersHeader && (
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/75 px-3 py-2 text-xs text-[var(--ink-muted)]">
            <span>{t('groupSteps.includedPlayers')}</span>
            {(() => {
              const tokens = memberTokensForGroup(
                match,
                activePhasePlayers,
                pendingGroup.id as GroupEntityId,
              )
              if (tokens.length === 0) {
                return <span>{t('groupSteps.noMatchingPlayers')}</span>
              }
              return (
                <EventLogText
                  text={tokens.join(locale === 'en' ? ', ' : '、')}
                  roles={match.script.roles}
                  players={activePhasePlayers}
                />
              )
            })()}
          </div>
        )}

        {groupSpecificActions.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <p className="px-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
              {t('groupSteps.groupExclusiveActions')}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {groupSpecificActions.map((opt, i) => (
                <GroupActionCard
                  key={opt.id}
                  action={opt}
                  quickIndex={i + 1}
                  showQuickDigits={showQuickDigits}
                  onPick={() =>
                    dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: opt })
                  }
                />
              ))}
            </div>
          </section>
        )}

        {showMembersHeader && (
          <section className="flex flex-col gap-1.5">
            <p className="px-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
              {t('groupSteps.groupUniversalActions')}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {playerRecordActions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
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
                  <span className="shrink-0 text-[10px] text-[var(--ink-muted)]">
                    {opt.tag}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <button
          type="button"
          data-composer-back="true"
          onClick={() => dispatch({ type: 'SWITCH_TO_ROOT_PICKER' })}
          className="btn-secondary min-h-10 w-full px-3 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('groupSteps.backToSubjects')}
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
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-1.5">
          {pendingGroupParentAction.children.map((opt, i) => (
            <GroupActionCard
              key={opt.id}
              action={opt}
              quickIndex={i + 1}
              showQuickDigits={showQuickDigits}
              onPick={() =>
                dispatch({ type: 'PICK_GROUP_SUB_ACTION', action: opt })
              }
            />
          ))}
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'group-menu-from-submenu' })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('groupSteps.backToEntity', { label: pendingGroup.label })}
        </button>
      </div>
    )
  }

  if (recordPicker === 'group-player-target' && pendingGroup) {
    return (
      <div className="flex flex-col gap-2">
        {showRecipientInSubStep && (
          <StorytellerRecipientBar
            recipient={pending.pendingGroupRecipient}
            sortedPlayers={sortedPlayers}
            showSeatNumbers={match.settings.showSeatNumbers}
            onChange={handleRecipientChange}
          />
        )}
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) =>
            dispatch({ type: 'PICK_GROUP_TARGET_PLAYER', player: p })
          }
        />
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'group-from-player-target',
            })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          {t('groupSteps.backToEntity', {
            label: pendingGroupParentAction?.label ?? pendingGroup.label,
          })}
        </button>
      </div>
    )
  }

  if (recordPicker === 'group-role-picker' && pendingGroup) {
    return (
      <div className="flex flex-col gap-2">
        {showRecipientInSubStep && (
          <StorytellerRecipientBar
            recipient={pending.pendingGroupRecipient}
            sortedPlayers={sortedPlayers}
            showSeatNumbers={match.settings.showSeatNumbers}
            onChange={handleRecipientChange}
          />
        )}
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
          <div className="p-3">
            {match.script.roles.length > 0 ? (
              <>
                <label className="mb-2.5 block text-xs">
                  <span className="sr-only">{t('groupSteps.searchRolesSr')}</span>
                  <input
                    type="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder={t('groupSteps.searchRolesPlaceholder')}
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
                              dispatch({ type: 'PICK_GROUP_ROLE', role })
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
                      {t('groupSteps.noMatchRole', {
                        query: pending.roleChangeQuery.trim(),
                      })}
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-[var(--ink-muted)]">
                {t('groupSteps.emptyScriptRoles')}
              </p>
            )}
          </div>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'group-from-role-picker' })
            }
            className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
          >
            {pendingGroupAction?.kind === 'pick-player-then-role'
              ? t('groupSteps.backToPlayers')
              : t('groupSteps.backToEntity', {
                  label: pendingGroupParentAction?.label ?? pendingGroup.label,
                })}
          </button>
        </div>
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
      <div className="flex flex-col gap-2">
        {showRecipientInSubStep && (
          <StorytellerRecipientBar
            recipient={pending.pendingGroupRecipient}
            sortedPlayers={sortedPlayers}
            showSeatNumbers={match.settings.showSeatNumbers}
            onChange={handleRecipientChange}
          />
        )}
        <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
          <div className="p-3">
          {match.script.roles.length > 0 ? (
            <>
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>
                  {t('groupSteps.selectedRolesCount', {
                    count: pending.pendingGroupRoleIds.length,
                    max: maxRoles,
                  })}
                </span>
                {pending.pendingGroupRoleIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'CLEAR_GROUP_MULTI_ROLES' })}
                    className="text-[var(--accent-soft)] touch-manipulation"
                  >
                    {t('groupSteps.clearSelection')}
                  </button>
                )}
              </div>
              <label className="mb-2.5 block text-xs">
                <span className="sr-only">{t('groupSteps.searchRolesSr')}</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('groupSteps.searchRolesPlaceholder')}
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
              <div className="flex max-h-52 flex-col gap-2.5 overflow-y-auto pr-0.5">
                {groupedScriptRoles.map(([faction, list]) => (
                  <div key={faction}>
                    <p className="mb-1 text-xs text-[var(--ink-muted)]">
                      {getFactionLabel(faction as RoleDef['faction'], locale)}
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
                            className={`min-h-9 rounded-[2px] border px-0.5 py-0.5 touch-manipulation disabled:opacity-45 ${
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
              {t('groupSteps.emptyScriptRoles')}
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
            {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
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
              {t('modal.addToDraftContinue')}
            </button>
            <button
              type="button"
              data-composer-back="true"
              onClick={() =>
                dispatch({
                  type: 'NAVIGATE_BACK',
                  target: 'group-from-multi-role',
                })
              }
              className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
            >
              {t('groupSteps.backToEntity', { label: pendingGroup.label })}
            </button>
          </div>
        </div>
        </div>
      </div>
    )
  }

  if (recordPicker === 'group-award-picker') {
    return (
      <GroupAwardPickerStep
        match={match}
        activePhasePlayers={activePhasePlayers}
        liveStatusSync={liveStatusSync}
        endWithPeriod={state.endWithPeriod}
        showQuickDigits={showQuickDigits}
        dispatch={dispatch}
        onOpenAwardsModal={onOpenAwardsModal}
      />
    )
  }

  if (
    recordPicker === 'group-storyteller-ability' &&
    storytellerAbilityContext
  ) {
    return (
      <StorytellerUseRoleAbilityStep
        context={storytellerAbilityContext}
        match={match}
        activePhasePlayers={activePhasePlayers}
        isEditing={isEditing}
        dispatch={dispatch}
      />
    )
  }

  if (recordPicker === 'global-announce-winner') {
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {announceWinnerOptions.map((opt, i) => (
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
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'root-from-global' })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('groupSteps.backToSubjects')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'global-announce-winner-custom') {
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <label className="block text-xs text-[var(--ink-muted)]">
          {t('groupSteps.customWinnerLabel')}
          <input
            type="text"
            autoFocus={shouldAutoFocusInput()}
            className="mt-1 min-h-11 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-2 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('groupSteps.customWinnerPlaceholder')}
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
            <span>{t('groupSteps.willLogAs')}</span>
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
              {t('groupSteps.customWinnerPreview', {
                label: normalizeCustomAlignmentLabel(
                  pending.customWinnerText,
                  locale,
                ),
              })}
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
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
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
            {t('modal.addToDraftContinue')}
          </button>
          <button
            type="button"
            data-composer-back="true"
            onClick={() =>
              dispatch({ type: 'NAVIGATE_BACK', target: 'announce-winner' })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('groupSteps.backToWinner')}
          </button>
        </div>
      </div>
    )
  }

  if (recordPicker === 'global-field-stats-today-votes') {
    const autoSet = new Set(pending.todayVotesAutoIds)
    const selectedSet = new Set(pending.todayVotesSelectedIds)
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            {t('groupSteps.todayVotesSummary', {
              auto: pending.todayVotesAutoIds.length,
              selected: pending.todayVotesSelectedIds.length,
            })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => dispatch({ type: 'RESET_TODAY_VOTES_TO_AUTO' })}
              className="text-[var(--accent-soft)] underline-offset-2 hover:underline touch-manipulation"
            >
              {t('groupSteps.resetTodayVotes')}
            </button>
            {sortedPlayers.length > 0 && (
              <button
                type="button"
                onClick={() => dispatch({ type: 'SELECT_ALL_TODAY_VOTES' })}
                className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
              >
                {t('groupSteps.selectAll')}
              </button>
            )}
            {pending.todayVotesSelectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => dispatch({ type: 'CLEAR_TODAY_VOTES' })}
                className="text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
              >
                {t('groupSteps.clear')}
              </button>
            )}
          </div>
        </div>

        {sortedPlayers.length > 0 ? (
          <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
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
                  className={`flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-[2px] border px-2 py-1.5 text-xs select-none transition ${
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
                      {playerOptionLabel(match, p, locale)}
                    </span>
                  </span>
                  {isAuto && (
                    <span className="shrink-0 text-[10px] font-medium text-[var(--brass)]">
                      {t('groupSteps.loggedBadge')}
                    </span>
                  )}
                </label>
              )
            })}
          </div>
        ) : (
          <p className="py-2 text-xs text-[var(--ink-muted)]">
            {t('groupSteps.noPlayersTable')}
          </p>
        )}

        <button
          type="button"
          onClick={() =>
            dispatch({ type: 'CONFIRM_TODAY_VOTES', commitDirectly: true })
          }
          className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
        >
          {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
        </button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch({ type: 'CONFIRM_TODAY_VOTES', commitDirectly: false })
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
                target: 'field-stats-from-today-votes',
              })
            }
            className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
          >
            {t('groupSteps.backToStatsReport')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
      {fieldStatsOptions.map((opt, i) => (
        <button
          key={opt.id}
          type="button"
          data-quick-pick-index={i < 9 ? i + 1 : undefined}
          onClick={() =>
            dispatch({ type: 'PICK_FIELD_STATS_REPORT', optionId: opt.id })
          }
          className={`flex min-h-12 w-full items-center justify-between px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
            i > 0 ? 'border-t border-[var(--line)]' : ''
          } bg-[var(--bg-deep)]/40`}
        >
          <span>{opt.label}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            {showQuickDigits && i < 9 && (
              <kbd className="hidden rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                {i + 1}
              </kbd>
            )}
            {opt.id === 'today-votes' && (
              <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                ›
              </span>
            )}
          </span>
        </button>
      ))}
      <button
        type="button"
        data-composer-back="true"
        onClick={() =>
          dispatch({ type: 'NAVIGATE_BACK', target: 'root-from-global' })
        }
        className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
      >
        {t('groupSteps.backToSubjects')}
      </button>
    </div>
  )
}
