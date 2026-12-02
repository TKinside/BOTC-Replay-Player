import { useMemo, useState } from 'react'
import { reducePlayerStatuses, type Match } from '@/domain'
import {
  customAlignmentName,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import { StatusEffectRegistry } from '@/registries'
import { RoleIcon } from './RoleIcon'

type Props = {
  match: Match
  /** Optional pre-computed latest effective player states from derivePlayerTimeline. */
  effectivePlayers?: readonly EffectivePlayer[]
  /** Optional pre-computed initial round-table player states from derivePlayerTimeline. */
  initialPlayers?: readonly EffectivePlayer[]
  selectedPlayerId?: string
  onSelectPlayer: (playerId: string) => void
  /** Which field seat taps currently fill — shown in the sticky caption. */
  pickFieldLabel: string
}

type StatusPanelMode = 'realtime' | 'initial'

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
  pickFieldLabel,
}: Props) {
  const [mobileMode, setMobileMode] = useState<StatusPanelMode>('realtime')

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

  const statusByPlayer = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const row of reducePlayerStatuses(match.events)) {
      map.set(row.playerId, row.statuses)
    }
    return map
  }, [match.events])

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
        statusByPlayer={statusByPlayer}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={onSelectPlayer}
        mobileMode={mobileMode}
        onChangeMobileMode={setMobileMode}
        className={mobileMode === 'realtime' ? 'block' : 'hidden lg:block'}
      />

      <StatusPanelCard
        match={match}
        title="圆桌状态（开局）"
        ariaLabel="开局圆桌状态"
        caption={`${initialSorted.length} 人 · 开局指派 · ${pickFieldLabel}`}
        players={initialSorted}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={onSelectPlayer}
        mobileMode={mobileMode}
        onChangeMobileMode={setMobileMode}
        className={mobileMode === 'initial' ? 'block' : 'hidden lg:block'}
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
  statusByPlayer,
  selectedPlayerId,
  onSelectPlayer,
  mobileMode,
  onChangeMobileMode,
  className,
}: {
  match: Match
  title: string
  ariaLabel: string
  caption: string
  players: readonly EffectivePlayer[]
  statusByPlayer?: ReadonlyMap<string, string[]>
  selectedPlayerId?: string
  onSelectPlayer?: (playerId: string) => void
  mobileMode: StatusPanelMode
  onChangeMobileMode: (mode: StatusPanelMode) => void
  className?: string
}) {
  return (
    <section
      aria-label={ariaLabel}
      className={`shrink-0 border-b border-[var(--line)] bg-[var(--bg-deep)]/95 px-1 pb-2 pt-1 backdrop-blur-sm lg:rounded-lg lg:border lg:border-[var(--line)] lg:bg-[var(--bg-panel)] lg:px-3 lg:py-3 lg:backdrop-blur-none ${className ?? ''}`}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate text-sm font-medium text-[var(--ink)]">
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
      <ul className="grid max-h-[min(42vh,20rem)] grid-cols-2 gap-1.5 overflow-y-auto overscroll-contain pr-0.5 lg:max-h-none lg:grid-cols-1 xl:grid-cols-2">
        {players.map((player) => (
          <SeatStatusChip
            key={player.id}
            match={match}
            player={player}
            statuses={statusByPlayer?.get(player.id) ?? []}
            selected={
              Boolean(onSelectPlayer) && player.id === selectedPlayerId
            }
            onSelect={
              onSelectPlayer ? () => onSelectPlayer(player.id) : undefined
            }
          />
        ))}
      </ul>
    </section>
  )
}

function SeatStatusChip({
  match,
  player,
  statuses,
  selected,
  onSelect,
}: {
  match: Match
  player: EffectivePlayer
  statuses: string[]
  selected: boolean
  onSelect?: () => void
}) {
  const { mainRole, overrideRole, trueRole, seatRoleLabel } = resolveSeatRoles(
    player,
    match.script.roles,
  )
  const alignmentColor = resolvePlayerMentionColor(
    trueRole,
    player.alignment,
    player.alignmentColor,
  )
  const customAlignLabel = customAlignmentName(player.alignment)
  const dead = statuses.includes('dead')
  const statusLabels = statuses
    .map((id) => StatusEffectRegistry.get(id)?.label)
    .filter((label): label is string => Boolean(label))

  const content = (
    <>
      <RoleIcon
        role={mainRole}
        badgeRole={overrideRole}
        size={32}
        className={overrideRole ? 'mr-0.5' : undefined}
        seatLabel={
          match.settings.showSeatNumbers ? player.seatIndex + 1 : undefined
        }
      />
      <span className="min-w-0 flex-1">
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
          {statusLabels.length > 0 ? ` · ${statusLabels.join('·')}` : ''}
        </span>
      </span>
    </>
  )

  if (!onSelect) {
    return (
      <li>
        <div
          className={`flex min-h-12 w-full items-center gap-2 rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1.5 text-left ${
            dead ? 'opacity-60' : ''
          }`}
        >
          {content}
        </div>
      </li>
    )
  }

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={`flex min-h-12 w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left touch-manipulation transition active:scale-[0.98] ${
          selected
            ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)]'
            : 'border-[var(--line)] bg-[var(--bg-panel)]'
        } ${dead ? 'opacity-60' : ''}`}
      >
        {content}
      </button>
    </li>
  )
}
