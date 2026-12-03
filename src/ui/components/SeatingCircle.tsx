import { useMemo, useState, type CSSProperties } from 'react'
import {
  reducePlayerStatuses,
  type Match,
  type Player,
  type RoleDef,
} from '@/domain'
import { resolveScriptLogoUrl } from '@/adapters/script/townsquareJson'
import {
  defaultAlignmentForFaction,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import { StatusEffectRegistry } from '@/registries'
import { toParchmentMentionInk } from '../lib/factionColor'
import {
  DefaultScriptEmblem,
  TarotCornerBrackets,
} from './GrimoireOrnaments'
import { RoleIcon } from './RoleIcon'

interface SeatingCircleProps {
  match: Match
  selectedPlayerId?: string
  onSelectPlayer: (playerId: string) => void
  /** Slightly denser layout for embedding under other tabs. */
  compact?: boolean
}

export function SeatingCircle({
  match,
  selectedPlayerId,
  onSelectPlayer,
  compact = false,
}: SeatingCircleProps) {
  const players = match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  const n = Math.max(players.length, 1)
  const radius = players.length <= 6 ? 37.5 : players.length <= 12 ? 39.5 : 41.5
  const tokenWidth =
    players.length >= 13 ? '4.1rem' : compact ? '4.25rem' : '4.9rem'

  const statusByPlayer = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const row of reducePlayerStatuses(match.events)) {
      map.set(row.playerId, row.statuses)
    }
    return map
  }, [match.events])

  const [logoFailedUrl, setLogoFailedUrl] = useState<string | null>(null)
  const scriptLogoUrl = resolveScriptLogoUrl(match.script)
  const showLogoImage = Boolean(
    scriptLogoUrl && logoFailedUrl !== scriptLogoUrl,
  )

  return (
    <div
      className={
        compact
          ? 'relative mx-auto w-full max-w-[24rem]'
          : 'grimoire-card relative overflow-hidden p-3 sm:p-5'
      }
    >
      {!compact && <TarotCornerBrackets ornate />}

      <div
        className={`relative z-10 mx-auto aspect-square w-full touch-manipulation ${
          compact ? 'max-w-[23rem]' : 'max-w-[35rem]'
        }`}
        style={{ minHeight: compact ? 250 : 320 }}
      >
        <AstrolabeBackdrop />

        <CrystalBallCenterpiece
          scriptName={match.script.name}
          playerCount={players.length}
          logoUrl={showLogoImage ? scriptLogoUrl : undefined}
          onLogoError={() => {
            if (scriptLogoUrl) setLogoFailedUrl(scriptLogoUrl)
          }}
          compact={compact}
        />

        {players.map((player, i) => {
          const angle = (Math.PI * 2 * i) / n - Math.PI / 2
          const x = 50 + radius * Math.cos(angle)
          const y = 50 + radius * Math.sin(angle)
          const { mainRole, overrideRole, trueRole, seatRoleLabel } =
            resolveSeatRoles(player, match.script.roles)
          return (
            <SeatToken
              key={player.id}
              player={player}
              role={mainRole}
              overrideRole={overrideRole}
              trueRole={trueRole}
              roleLabel={seatRoleLabel}
              statuses={statusByPlayer.get(player.id) ?? []}
              selected={player.id === selectedPlayerId}
              showSeat={match.settings.showSeatNumbers}
              tokenWidth={tokenWidth}
              iconSize={compact ? 36 : 42}
              style={{ left: `${x}%`, top: `${y}%` }}
              onClick={() => onSelectPlayer(player.id)}
            />
          )
        })}

        {players.length === 0 && (
          <p className="font-manuscript absolute inset-x-0 bottom-5 text-center text-xs text-[var(--ink-muted)]">
            请在右侧增补玩家，座位将按顺时针排列于星盘之上
          </p>
        )}
      </div>
    </div>
  )
}

function AstrolabeBackdrop() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full text-[var(--brass)] opacity-[0.14] select-none"
      fill="none"
      viewBox="0 0 800 800"
    >
      <circle
        cx="400"
        cy="400"
        r="360"
        stroke="currentColor"
        strokeDasharray="2 7"
        strokeWidth="1.1"
      />
      <circle cx="400" cy="400" r="342" stroke="currentColor" strokeWidth="1.2" />
      <circle
        cx="400"
        cy="400"
        r="298"
        stroke="currentColor"
        strokeDasharray="7 5"
        strokeWidth="1"
      />
      <circle cx="400" cy="400" r="228" stroke="currentColor" strokeWidth="0.85" />
      <circle
        cx="400"
        cy="400"
        r="164"
        stroke="currentColor"
        strokeDasharray="3 5"
        strokeWidth="1"
      />
      <line x1="400" y1="40" x2="400" y2="760" stroke="currentColor" strokeWidth="0.8" />
      <line x1="40" y1="400" x2="760" y2="400" stroke="currentColor" strokeWidth="0.8" />
      <line
        x1="144"
        y1="144"
        x2="656"
        y2="656"
        stroke="currentColor"
        strokeDasharray="4 6"
        strokeWidth="0.65"
      />
      <line
        x1="656"
        y1="144"
        x2="144"
        y2="656"
        stroke="currentColor"
        strokeDasharray="4 6"
        strokeWidth="0.65"
      />
      <text
        x="400"
        y="30"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="serif"
        fontSize="15"
        fontWeight="600"
        letterSpacing="2"
      >
        XII
      </text>
      <text
        x="772"
        y="406"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="serif"
        fontSize="15"
        fontWeight="600"
      >
        III
      </text>
      <text
        x="400"
        y="784"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="serif"
        fontSize="15"
        fontWeight="600"
        letterSpacing="2"
      >
        VI
      </text>
      <text
        x="28"
        y="406"
        textAnchor="middle"
        fill="currentColor"
        fontFamily="serif"
        fontSize="15"
        fontWeight="600"
      >
        IX
      </text>
    </svg>
  )
}

function CrystalBallCenterpiece({
  scriptName,
  playerCount,
  logoUrl,
  onLogoError,
  compact,
}: {
  scriptName: string
  playerCount: number
  logoUrl?: string
  onLogoError: () => void
  compact: boolean
}) {
  const outerSizeClass = compact
    ? 'size-[36%] min-w-[7.25rem] min-h-[7.25rem]'
    : 'size-[35%] min-w-[9.5rem] min-h-[9.5rem]'

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div
        className={`relative flex items-center justify-center rounded-full p-[3px] shadow-[0_8px_22px_rgb(43_36_29_/_0.14)] ${outerSizeClass}`}
        style={{
          background:
            'linear-gradient(135deg, #c9a96e 0%, #9c7a3c 50%, #7a5c28 100%)',
        }}
      >
        {/* Cardinal brass bezel ticks */}
        <span
          aria-hidden="true"
          className="absolute top-0 left-1/2 h-1.5 w-px -translate-x-1/2 bg-[#5c4319]/75"
        />
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-1/2 h-1.5 w-px -translate-x-1/2 bg-[#5c4319]/75"
        />
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-0 h-px w-1.5 -translate-y-1/2 bg-[#5c4319]/75"
        />
        <span
          aria-hidden="true"
          className="absolute top-1/2 right-0 h-px w-1.5 -translate-y-1/2 bg-[#5c4319]/75"
        />

        <div className="grimoire-crystal-orb relative flex size-full flex-col items-center justify-center overflow-hidden rounded-full border border-[#fbf8f0]/60 px-3 text-center">
          {/* Upper-left soft quartz specular highlight */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-2 left-4 h-[26%] w-[48%] -rotate-[22deg] rounded-full opacity-60"
            style={{
              background:
                'linear-gradient(160deg, rgb(255 255 255 / 0.88) 0%, rgb(255 255 255 / 0) 78%)',
            }}
          />

          {logoUrl ? (
            <>
              <img
                src={logoUrl}
                alt={scriptName}
                referrerPolicy="no-referrer"
                onError={onLogoError}
                className="relative z-10 mb-1 max-h-[52%] max-w-[82%] object-contain drop-shadow-[0_1px_2px_rgb(255_255_255_/_0.7)]"
              />
              <span className="relative z-10 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                {playerCount} 位玩家
              </span>
            </>
          ) : (
            <>
              <DefaultScriptEmblem
                className={`relative z-10 mb-1 text-[var(--crystal)]/85 ${
                  compact ? 'size-6' : 'size-8'
                }`}
              />
              <div className="font-manuscript relative z-10 max-w-full truncate text-sm font-semibold text-[var(--ink)] sm:text-base">
                {scriptName}
              </div>
              <span
                aria-hidden="true"
                className="relative z-10 my-1 h-px w-8 bg-[var(--brass)]/55"
              />
              <div className="relative z-10 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                {playerCount} 位玩家
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function SeatToken({
  player,
  role,
  overrideRole,
  trueRole,
  roleLabel,
  statuses,
  selected,
  showSeat,
  tokenWidth,
  iconSize,
  style,
  onClick,
}: {
  player: Player
  role?: RoleDef
  overrideRole?: RoleDef
  trueRole?: RoleDef
  roleLabel: string
  statuses: string[]
  selected: boolean
  showSeat: boolean
  tokenWidth: string
  iconSize: number
  style: CSSProperties
  onClick: () => void
}) {
  const dead = statuses.includes('dead')
  const alignmentColor = toParchmentMentionInk(
    resolvePlayerMentionColor(
      trueRole,
      defaultAlignmentForFaction(trueRole?.faction),
    ),
  )
  const statusLabels = statuses
    .map((id) => StatusEffectRegistry.get(id)?.label)
    .filter((label): label is string => Boolean(label))

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={`${player.name} · ${roleLabel}`}
      // Selection = outer container border only. Keep RoleIcon parchment disc untouched.
      className={`absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 rounded border bg-[var(--bg-elevated)]/92 px-1.5 py-1.5 text-center shadow-xs transition active:scale-95 ${
        selected
          ? 'border-[var(--brass)] ring-2 ring-[var(--brass)]/35 shadow-sm'
          : 'border-[var(--line)] hover:border-[var(--line-ornament)]'
      } ${dead ? 'opacity-60' : ''}`}
      style={{ ...style, width: tokenWidth, minHeight: 68 }}
    >
      {showSeat && (
        <span className="absolute -top-1.5 -left-1.5 inline-flex size-4 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-rail)] text-[9px] font-semibold text-[var(--ink)] tabular-nums">
          {player.seatIndex + 1}
        </span>
      )}
      <RoleIcon
        role={role}
        badgeRole={overrideRole}
        size={iconSize}
        className={overrideRole ? 'mb-0.5' : undefined}
        seatLabel={showSeat ? player.seatIndex + 1 : undefined}
      />
      <span
        className="w-full truncate text-[11px] font-semibold leading-tight text-[var(--ink)]"
        style={alignmentColor ? { color: alignmentColor } : undefined}
      >
        {player.name}
      </span>
      <span
        className="w-full truncate text-[10px] leading-tight text-[var(--ink-muted)]"
        style={alignmentColor ? { color: alignmentColor } : undefined}
      >
        {roleLabel}
      </span>
      {statusLabels.length > 0 && (
        <span className="w-full truncate text-[9px] font-medium leading-tight text-[var(--accent-soft)]">
          {statusLabels.join('·')}
        </span>
      )}
    </button>
  )
}
