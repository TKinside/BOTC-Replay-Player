import { useMemo, useState } from 'react'
import type { ManualPlayerStatusOverrides, Match } from '@/domain'
import {
  customAlignmentName,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import {
  computeTableNightOrderRanks,
  getOrderedNightActors,
} from '@/lib/nightOrder'
import {
  addPlayerCustomStatusOverride,
  DEAD_STATUS_KEY,
  deriveLivePlayerStatuses,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  togglePlayerStatusOverride,
  type PlayerLiveStatus,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import { toParchmentMentionInk } from '../lib/factionColor'
import type { SeatSelectionMode } from '../lib/recordComposerMachine'
import {
  BUILTIN_CONDITION_TOGGLES,
  buildStatusPillItems,
} from '../lib/statusBadgeStyle'
import {
  StarDiamondDivider,
  TarotCornerBrackets,
} from './GrimoireOrnaments'
import { NightOrderBadge, NightOrderCrestIcon } from './NightOrderBadge'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

type Props = {
  match: Match
  /** Optional pre-computed latest effective player states from derivePlayerTimeline. */
  effectivePlayers?: readonly EffectivePlayer[]
  /** Optional pre-computed initial round-table player states from derivePlayerTimeline. */
  initialPlayers?: readonly EffectivePlayer[]
  selectedPlayerId?: string
  onSelectPlayer: (playerId: string) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  /** Which field seat taps currently fill — shown in the sticky caption. */
  pickFieldLabel: string
  seatSelectionMode?: SeatSelectionMode | null
  onCancelSeatSelection?: () => void
}

type StatusPanelMode = 'realtime' | 'initial'
type NightFocusMode = 'all' | 'first' | 'other'

/**
 * Sticky, scannable 圆桌状态 for the log tab.
 * Desktop (`lg+`) stacks two matching panels: 实时状态 (live) and 开局状态 (initial).
 * Mobile (`<lg`) keeps one compact sticky panel with a quick 实时/开局 switcher.
 */
export function SeatingStatusPanel({
  match,
  effectivePlayers,
  initialPlayers,
  selectedPlayerId,
  onSelectPlayer,
  onUpdateStatusOverrides,
  pickFieldLabel,
  seatSelectionMode,
  onCancelSeatSelection,
}: Props) {
  const [mobileMode, setMobileMode] = useState<StatusPanelMode>('realtime')
  const effectiveMobileMode: StatusPanelMode = seatSelectionMode?.active
    ? 'realtime'
    : mobileMode

  const fallbackTimeline = useMemo(
    () =>
      effectivePlayers && initialPlayers
        ? null
        : derivePlayerTimeline(match),
    [effectivePlayers, initialPlayers, match],
  )

  const latestSorted = useMemo(() => {
    const source =
      effectivePlayers ?? fallbackTimeline?.latestPlayers ?? match.players
    return source.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  }, [effectivePlayers, fallbackTimeline, match.players])

  const initialSorted = useMemo(() => {
    const source =
      initialPlayers ?? fallbackTimeline?.initialPlayers ?? match.players
    return source.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  }, [initialPlayers, fallbackTimeline, match.players])

  const statusSync = useMemo(
    () => deriveLivePlayerStatuses(match, fallbackTimeline ?? undefined),
    [match, fallbackTimeline],
  )

  if (latestSorted.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-3 py-3 text-center text-xs text-[var(--ink-muted)]">
        圆桌尚无玩家 — 请先到「圆桌」加人并指派角色
      </div>
    )
  }

  return (
    <div className="-mx-1 lg:mx-0 lg:flex lg:max-h-[calc(100dvh-4.5rem)] lg:flex-col lg:gap-3 lg:overflow-y-auto lg:overscroll-contain lg:pr-0.5">
      <StatusPanelCard
        match={match}
        title="圆桌状态（实时）"
        ariaLabel="实时圆桌状态"
        caption={`${latestSorted.length} 人 · ${pickFieldLabel}`}
        players={latestSorted}
        statusSync={statusSync}
        selectedPlayerId={selectedPlayerId}
        seatSelectionMode={seatSelectionMode}
        onCancelSeatSelection={onCancelSeatSelection}
        onSelectPlayer={onSelectPlayer}
        onUpdateStatusOverrides={onUpdateStatusOverrides}
        mobileMode={effectiveMobileMode}
        onChangeMobileMode={setMobileMode}
        className={
          effectiveMobileMode === 'realtime' ? 'block' : 'hidden lg:block'
        }
      />

      <StarDiamondDivider className="hidden lg:flex" />

      <StatusPanelCard
        match={match}
        title="圆桌状态（开局）"
        ariaLabel="开局圆桌状态"
        caption={`${initialSorted.length} 人 · 开局指派 · ${pickFieldLabel}`}
        players={initialSorted}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={onSelectPlayer}
        mobileMode={effectiveMobileMode}
        onChangeMobileMode={setMobileMode}
        className={
          effectiveMobileMode === 'initial' ? 'block' : 'hidden lg:block'
        }
      />
    </div>
  )
}

function StatusPanelCard({
  match,
  title,
  ariaLabel,
  caption,
  players,
  statusSync,
  selectedPlayerId,
  seatSelectionMode,
  onCancelSeatSelection,
  onSelectPlayer,
  onUpdateStatusOverrides,
  mobileMode,
  onChangeMobileMode,
  className,
}: {
  match: Match
  title: string
  ariaLabel: string
  caption: string
  players: readonly EffectivePlayer[]
  statusSync?: PlayerStatusSyncResult
  selectedPlayerId?: string
  seatSelectionMode?: SeatSelectionMode | null
  onCancelSeatSelection?: () => void
  onSelectPlayer?: (playerId: string) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  mobileMode: StatusPanelMode
  onChangeMobileMode: (mode: StatusPanelMode) => void
  className?: string
}) {
  const [nightFocus, setNightFocus] = useState<NightFocusMode>('all')
  const [managingPlayerId, setManagingPlayerId] = useState<string | null>(null)
  const [customInput, setCustomInput] = useState('')
  const selectionActive = Boolean(seatSelectionMode?.active)

  const nightOrder = useMemo(
    () =>
      computeTableNightOrderRanks(
        players,
        match.script.roles,
        match.script.meta,
      ),
    [players, match.script.roles, match.script.meta],
  )
  const firstActors = useMemo(
    () => getOrderedNightActors(players, nightOrder, 'first'),
    [players, nightOrder],
  )
  const otherActors = useMemo(
    () => getOrderedNightActors(players, nightOrder, 'other'),
    [players, nightOrder],
  )

  const hasAnyNightOrder =
    nightOrder.hasAnyFirstNight || nightOrder.hasAnyOtherNight
  const effectiveNightFocus: NightFocusMode = selectionActive
    ? 'all'
    : nightFocus === 'first' && !nightOrder.hasAnyFirstNight
      ? 'all'
      : nightFocus === 'other' && !nightOrder.hasAnyOtherNight
        ? 'all'
        : nightFocus

  const focusedActors =
    effectiveNightFocus === 'first'
      ? firstActors
      : effectiveNightFocus === 'other'
        ? otherActors
        : []

  const showFirstSlot =
    nightOrder.hasAnyFirstNight && effectiveNightFocus !== 'other'
  const showOtherSlot =
    nightOrder.hasAnyOtherNight && effectiveNightFocus !== 'first'

  const managingPlayer =
    statusSync && onUpdateStatusOverrides && managingPlayerId
      ? players.find((p) => p.id === managingPlayerId)
      : undefined
  const managingStatus = managingPlayer
    ? statusSync?.byPlayerId.get(managingPlayer.id)
    : undefined

  return (
    <section
      aria-label={ariaLabel}
      className={`grimoire-card relative shrink-0 overflow-hidden px-2.5 py-2.5 lg:px-3.5 lg:py-3 ${className ?? ''}`}
    >
      <TarotCornerBrackets />
      <div className="relative z-10 mb-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="font-manuscript truncate text-sm font-semibold text-[var(--ink)]">
            {title}
          </h3>
          <div
            role="group"
            aria-label="切换圆桌状态视图"
            className="inline-flex shrink-0 overflow-hidden rounded border border-[var(--line)] text-[11px] lg:hidden"
          >
            <button
              type="button"
              onClick={() => onChangeMobileMode('realtime')}
              aria-pressed={mobileMode === 'realtime'}
              className={`px-1.5 py-0.5 touch-manipulation ${
                mobileMode === 'realtime'
                  ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              实时
            </button>
            <button
              type="button"
              onClick={() => onChangeMobileMode('initial')}
              aria-pressed={mobileMode === 'initial'}
              className={`border-l border-[var(--line)] px-1.5 py-0.5 touch-manipulation ${
                mobileMode === 'initial'
                  ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              开局
            </button>
          </div>
        </div>
        <p className="truncate text-xs text-[var(--ink-muted)]">{caption}</p>
      </div>

      {seatSelectionMode?.active && (
        <div
          data-testid="seat-selection-banner"
          className="relative z-10 mb-2 flex items-center justify-between gap-2 rounded-md border border-[var(--crystal)]/45 bg-[var(--crystal)]/10 px-2.5 py-2 text-xs"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="shrink-0 rounded bg-[var(--crystal)] px-1.5 py-0.5 text-[10px] font-medium text-[#fbf8f0]">
              {seatSelectionMode.modeBadge}
            </span>
            <span className="truncate font-medium text-[var(--ink)]">
              {seatSelectionMode.prompt}
            </span>
          </div>
          {onCancelSeatSelection && (
            <button
              type="button"
              onClick={onCancelSeatSelection}
              className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
            >
              取消
            </button>
          )}
        </div>
      )}

      {hasAnyNightOrder && (
        <div className="mb-2 space-y-1.5">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-1.5 px-0.5">
            <div
              role="group"
              aria-label="筛选夜晚行动顺位"
              className="inline-flex items-center gap-0.5 rounded border border-[var(--line)] bg-[var(--bg-deep)]/85 p-0.5 text-[11px]"
            >
              <button
                type="button"
                onClick={() => setNightFocus('all')}
                aria-pressed={effectiveNightFocus === 'all'}
                className={`whitespace-nowrap rounded px-2 py-0.5 transition-colors touch-manipulation ${
                  effectiveNightFocus === 'all'
                    ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                全部
              </button>
              {nightOrder.hasAnyFirstNight && (
                <button
                  type="button"
                  onClick={() =>
                    setNightFocus((cur) => (cur === 'first' ? 'all' : 'first'))
                  }
                  aria-pressed={effectiveNightFocus === 'first'}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 transition-colors touch-manipulation ${
                    effectiveNightFocus === 'first'
                      ? 'bg-[var(--accent)] font-medium text-[#fbf8f0] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <NightOrderCrestIcon kind="first" size={14} />
                  <span>首夜</span>
                  <span className="text-[10px] opacity-85 tabular-nums">
                    {firstActors.length}
                  </span>
                </button>
              )}
              {nightOrder.hasAnyOtherNight && (
                <button
                  type="button"
                  onClick={() =>
                    setNightFocus((cur) => (cur === 'other' ? 'all' : 'other'))
                  }
                  aria-pressed={effectiveNightFocus === 'other'}
                  className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 transition-colors touch-manipulation ${
                    effectiveNightFocus === 'other'
                      ? 'bg-[var(--crystal)] font-medium text-[#fbf8f0] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <NightOrderCrestIcon kind="other" size={14} />
                  <span>次夜</span>
                  <span className="text-[10px] opacity-85 tabular-nums">
                    {otherActors.length}
                  </span>
                </button>
              )}
            </div>
            <span className="text-[10px] text-[var(--ink-muted)]">
              {effectiveNightFocus === 'all'
                ? '左首夜 · 右次夜'
                : '点下方顺位快速记录'}
            </span>
          </div>

          {effectiveNightFocus !== 'all' && focusedActors.length > 0 && (
            <div
              data-testid="night-order-sequence-strip"
              className={`relative z-10 flex flex-wrap items-center gap-1 rounded border px-2 py-1.5 ${
                effectiveNightFocus === 'first'
                  ? 'border-[var(--accent)]/35 bg-[var(--accent)]/[0.06]'
                  : 'border-[var(--crystal)]/35 bg-[var(--crystal)]/[0.06]'
              }`}
            >
              {focusedActors.map(({ player, rank }, idx) => {
                const { seatRoleLabel } = resolveSeatRoles(
                  player,
                  match.script.roles,
                )
                return (
                  <span
                    key={player.id}
                    className="inline-flex items-center gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPlayer?.(player.id)}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] text-[var(--ink)] transition-colors hover:bg-[var(--bg-elevated)] active:scale-[0.98] touch-manipulation"
                      title={`${player.seatIndex + 1}. ${player.name}（${seatRoleLabel}）`}
                    >
                      <NightOrderBadge
                        kind={effectiveNightFocus}
                        rank={rank}
                        size={19}
                        withTestId={false}
                      />
                      <span className="max-w-[7.5rem] truncate font-medium">
                        {player.seatIndex + 1}.{player.name}
                      </span>
                      <span className="max-w-[5rem] truncate text-[10px] text-[var(--ink-muted)]">
                        {seatRoleLabel}
                      </span>
                    </button>
                    {idx < focusedActors.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="text-[10px] text-[var(--ink-muted)]/60"
                      >
                        ›
                      </span>
                    )}
                  </span>
                )
              })}
            </div>
          )}
        </div>
      )}

      {managingPlayer && statusSync && onUpdateStatusOverrides && (
        <div
          data-testid="seat-status-manager"
          className="relative z-10 mb-2 rounded-md border border-[var(--brass)]/45 bg-[var(--bg-elevated)] p-2 shadow-xs"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-[var(--ink)]">
              状态管理：{managingPlayer.seatIndex + 1}. {managingPlayer.name}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {managingStatus?.hasManualOverride && (
                <button
                  type="button"
                  data-testid="seat-status-reset"
                  onClick={() =>
                    onUpdateStatusOverrides(
                      resetPlayerStatusOverrides(match, managingPlayer.id),
                    )
                  }
                  className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
                >
                  恢复同步
                </button>
              )}
              <button
                type="button"
                data-testid="seat-status-manager-close"
                onClick={() => {
                  setManagingPlayerId(null)
                  setCustomInput('')
                }}
                className="rounded px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)] touch-manipulation"
              >
                收起
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="seat-status-toggle-dead"
              aria-pressed={Boolean(managingStatus?.dead)}
              onClick={() =>
                onUpdateStatusOverrides(
                  togglePlayerStatusOverride(
                    match,
                    statusSync,
                    managingPlayer.id,
                    DEAD_STATUS_KEY,
                  ),
                )
              }
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition touch-manipulation ${
                managingStatus?.dead
                  ? 'border-[#1b191d] bg-[#1b191d] font-medium text-[#fbf8f0]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[var(--ink-muted)]'
              }`}
            >
              <ShroudBadge size="xs" />
              <span>{managingStatus?.dead ? '已挂帷幕' : '死亡帷幕'}</span>
            </button>

            {BUILTIN_CONDITION_TOGGLES.map((cond) => {
              const active = Boolean(
                managingStatus?.conditions.includes(cond.id),
              )
              return (
                <button
                  key={cond.id}
                  type="button"
                  data-testid={`seat-status-toggle-${cond.id}`}
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateStatusOverrides(
                      togglePlayerStatusOverride(
                        match,
                        statusSync,
                        managingPlayer.id,
                        cond.id,
                      ),
                    )
                  }
                  className={`rounded border px-2 py-1 text-[11px] transition touch-manipulation ${
                    active
                      ? cond.activeClassName
                      : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[var(--ink-muted)]'
                  }`}
                >
                  {cond.label}
                </button>
              )
            })}
          </div>

          <form
            className="mt-1.5 flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = customInput.trim()
              if (!trimmed) return
              onUpdateStatusOverrides(
                addPlayerCustomStatusOverride(
                  match,
                  statusSync,
                  managingPlayer.id,
                  trimmed,
                ),
              )
              setCustomInput('')
            }}
          >
            <input
              type="text"
              data-testid="seat-status-custom-input"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="输入自定义状态（如：被迷住、红罗刹）…"
              className="min-w-0 flex-1 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
            />
            <button
              type="submit"
              data-testid="seat-status-custom-add"
              disabled={!customInput.trim()}
              className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--brass)] touch-manipulation disabled:opacity-45"
            >
              添加
            </button>
          </form>
        </div>
      )}

      <ul className="relative z-10 grid max-h-[min(42vh,20rem)] grid-cols-2 gap-1.5 overflow-y-auto overscroll-contain pr-0.5 lg:max-h-none lg:grid-cols-1 xl:grid-cols-2">
        {players.map((player) => {
          const rank = nightOrder.byPlayerId.get(player.id)
          const actsInFocusedNight =
            effectiveNightFocus === 'all'
              ? true
              : effectiveNightFocus === 'first'
                ? rank?.firstNightRank !== undefined
                : rank?.otherNightRank !== undefined
          const isCandidate = seatSelectionMode?.candidateIds
            ? seatSelectionMode.candidateIds.includes(player.id)
            : true
          const isSelectionPicked = Boolean(
            seatSelectionMode?.selectedIds.includes(player.id),
          )
          const liveStatus = statusSync?.byPlayerId.get(player.id)
          return (
            <SeatStatusChip
              key={player.id}
              match={match}
              player={player}
              liveStatus={liveStatus}
              firstNightRank={rank?.firstNightRank}
              otherNightRank={rank?.otherNightRank}
              reserveFirstNightSlot={showFirstSlot}
              reserveOtherNightSlot={showOtherSlot}
              nightFocus={effectiveNightFocus}
              dimmedByNightFilter={
                !actsInFocusedNight || (selectionActive && !isCandidate)
              }
              selected={
                Boolean(onSelectPlayer) &&
                (player.id === selectedPlayerId || isSelectionPicked)
              }
              managing={managingPlayer?.id === player.id}
              onSelect={
                onSelectPlayer ? () => onSelectPlayer(player.id) : undefined
              }
              onToggleManage={
                statusSync && onUpdateStatusOverrides
                  ? () => {
                      setManagingPlayerId((cur) =>
                        cur === player.id ? null : player.id,
                      )
                      setCustomInput('')
                    }
                  : undefined
              }
              onRemoveStatus={
                statusSync && onUpdateStatusOverrides
                  ? (statusKey) =>
                      onUpdateStatusOverrides(
                        removePlayerStatusOverride(
                          match,
                          statusSync,
                          player.id,
                          statusKey,
                        ),
                      )
                  : undefined
              }
            />
          )
        })}
      </ul>
    </section>
  )
}

function SeatStatusChip({
  match,
  player,
  liveStatus,
  firstNightRank,
  otherNightRank,
  reserveFirstNightSlot,
  reserveOtherNightSlot,
  nightFocus,
  dimmedByNightFilter,
  selected,
  managing,
  onSelect,
  onToggleManage,
  onRemoveStatus,
}: {
  match: Match
  player: EffectivePlayer
  liveStatus?: PlayerLiveStatus
  firstNightRank?: number
  otherNightRank?: number
  reserveFirstNightSlot: boolean
  reserveOtherNightSlot: boolean
  nightFocus: NightFocusMode
  dimmedByNightFilter: boolean
  selected: boolean
  managing: boolean
  onSelect?: () => void
  onToggleManage?: () => void
  onRemoveStatus?: (statusKey: string) => void
}) {
  const { mainRole, overrideRole, trueRole, seatRoleLabel } = resolveSeatRoles(
    player,
    match.script.roles,
  )
  const alignmentColor = toParchmentMentionInk(
    resolvePlayerMentionColor(
      trueRole,
      player.alignment,
      player.alignmentColor,
    ),
  )
  const customAlignLabel = customAlignmentName(player.alignment)
  const dead = Boolean(liveStatus?.dead)
  const pillItems = buildStatusPillItems(liveStatus)

  const hasNightSlots = reserveFirstNightSlot || reserveOtherNightSlot

  const focusHighlightClass =
    nightFocus === 'first' && firstNightRank !== undefined
      ? 'border-[var(--accent)]/45 bg-[var(--accent)]/[0.07]'
      : nightFocus === 'other' && otherNightRank !== undefined
        ? 'border-[var(--crystal)]/45 bg-[var(--crystal)]/[0.07]'
        : ''

  const mainRow = (
    <>
      {reserveFirstNightSlot && (
        <span className="flex w-6 shrink-0 items-center justify-center">
          {firstNightRank !== undefined ? (
            <NightOrderBadge
              kind="first"
              rank={firstNightRank}
              size={24}
              emphasized={nightFocus === 'first'}
            />
          ) : (
            <span
              aria-hidden="true"
              className="inline-block size-1.5 rounded-full bg-[var(--line)]/60"
            />
          )}
        </span>
      )}
      <span
        className={`relative inline-flex shrink-0 items-center justify-center ${
          dead ? 'opacity-70 saturate-75' : ''
        }`}
      >
        <RoleIcon
          role={mainRole}
          badgeRole={overrideRole}
          size={hasNightSlots ? 28 : 32}
          className={overrideRole ? 'mr-1' : undefined}
          seatLabel={
            match.settings.showSeatNumbers ? player.seatIndex + 1 : undefined
          }
        />
        {dead && (
          <ShroudBadge
            size="sm"
            className="absolute -top-1 left-1/2 z-10 -translate-x-1/2"
          />
        )}
      </span>
      <span className={`min-w-0 flex-1 ${dead ? 'opacity-70' : ''}`}>
        <span
          className="block truncate text-xs font-medium leading-tight text-[var(--ink)]"
          style={alignmentColor ? { color: alignmentColor } : undefined}
        >
          {match.settings.showSeatNumbers
            ? `${player.seatIndex + 1}. ${player.name}`
            : player.name}
        </span>
        <span className="block truncate text-[10px] leading-tight text-[var(--ink-muted)]">
          <span style={alignmentColor ? { color: alignmentColor } : undefined}>
            {seatRoleLabel}
            {customAlignLabel ? ` · ${customAlignLabel}` : ''}
          </span>
        </span>
      </span>
      {reserveOtherNightSlot && otherNightRank !== undefined && (
        <span className="flex w-6 shrink-0 items-center justify-center">
          <NightOrderBadge
            kind="other"
            rank={otherNightRank}
            size={24}
            emphasized={nightFocus === 'other'}
          />
        </span>
      )}
    </>
  )

  const layoutClass = hasNightSlots ? 'gap-1.5 px-1.5 py-1.5' : 'gap-2 px-2 py-1.5'
  const dimClass = dimmedByNightFilter ? 'opacity-50 hover:opacity-85' : ''

  return (
    <li>
      <div
        data-testid={`seat-status-card-${player.id}`}
        className={`flex flex-col rounded-md border transition-opacity ${
          selected
            ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] ring-1 ring-[var(--accent-soft)]/50'
            : managing
              ? 'border-[var(--brass)] bg-[var(--bg-elevated)]'
              : focusHighlightClass ||
                'border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--ink-muted)]/40'
        } ${dimClass}`}
      >
        <div className="flex items-center">
          {onSelect ? (
            <button
              type="button"
              onClick={onSelect}
              aria-pressed={selected}
              className={`flex min-h-12 min-w-0 flex-1 items-center ${layoutClass} text-left touch-manipulation transition active:scale-[0.98]`}
            >
              {mainRow}
            </button>
          ) : (
            <div className={`flex min-h-12 min-w-0 flex-1 items-center ${layoutClass}`}>
              {mainRow}
            </div>
          )}

          {onToggleManage && (
            <button
              type="button"
              data-testid={`seat-status-manage-${player.id}`}
              aria-expanded={managing}
              aria-label={`管理 ${player.name} 的状态`}
              title={
                liveStatus?.hasManualOverride
                  ? '管理状态（含手动调整）'
                  : '管理状态 / 生死帷幕'
              }
              onClick={onToggleManage}
              className={`relative mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded border text-[var(--ink-muted)] transition touch-manipulation ${
                managing
                  ? 'border-[var(--brass)] bg-[var(--brass)]/15 text-[var(--ink)]'
                  : 'border-transparent hover:border-[var(--line)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
              }`}
            >
              <svg
                aria-hidden="true"
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path
                  d="M2.5 4.5h11M2.5 8h7.5M2.5 11.5h5.5M12 9.5v4M10 11.5h4"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              {liveStatus?.hasManualOverride && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-[var(--brass)]"
                />
              )}
            </button>
          )}
        </div>

        {pillItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 border-t border-[var(--line)]/50 px-2 py-1">
            {pillItems.map((item) => (
              <span
                key={item.key}
                data-testid={`seat-status-pill-${player.id}-${item.label}`}
                className={`inline-flex max-w-full items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${item.pillClassName}`}
              >
                <span className="truncate">{item.label}</span>
                {onRemoveStatus && (
                  <button
                    type="button"
                    aria-label={`移除 ${item.label}`}
                    onClick={() => onRemoveStatus(item.key)}
                    className="ml-0.5 inline-flex size-3 shrink-0 items-center justify-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100 touch-manipulation"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
      </div>
    </li>
  )
}

