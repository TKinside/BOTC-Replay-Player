import { useMemo, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { type Match, type Player, type RoleDef } from '@/domain'
import { resolveScriptLogoUrl } from '@/adapters/script/townsquareJson'
import {
  defaultAlignmentForFaction,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import {
  deriveLivePlayerStatuses,
  type PlayerLiveStatus,
} from '@/lib/playerStatusSync'
import type { StatusColorSpec } from '@/lib/statusColors'
import tableCenterDiscUrl from '@/assets/images/table_center_disc_1796289245605.jpg'
import { toParchmentMentionInk } from '../lib/factionColor'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { MOTION_EASE } from '../lib/motionPrefs'
import { NARRATIVE_SPRING } from '../lib/narrativeMotion'
import {
  buildStatusPillItems,
  type StatusPillItem,
} from '../lib/statusBadgeStyle'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { RoleIcon } from './RoleIcon'
import { CrystalMistOverlay } from './motion/CrystalMistOverlay'
import { ShroudDropOverlay } from './motion/ShroudDropOverlay'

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

  const statusSync = useMemo(() => deriveLivePlayerStatuses(match), [match])
  const statusByPlayer = statusSync.byPlayerId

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

        <RoundTableCenterpiece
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
              liveStatus={statusByPlayer.get(player.id)}
              customStatusColors={statusSync.customStatusColors}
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
            请在右侧添加玩家，座位将按顺时针排列在圆桌上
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

function RoundTableCenterpiece({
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
  const [hovered, setHovered] = useState(false)
  const outerSizeClass = compact
    ? 'size-[37%] min-w-[7.5rem] min-h-[7.5rem]'
    : 'size-[37%] min-w-[10rem] min-h-[10rem]'

  if (logoUrl) {
    return (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          className={`pointer-events-auto relative flex flex-col items-center justify-center text-center ${outerSizeClass}`}
          data-testid="round-table-center-logo"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <CrystalMistOverlay hovered={hovered} part="halo" />
          <img
            src={logoUrl}
            alt={scriptName}
            referrerPolicy="no-referrer"
            onError={onLogoError}
            className="relative z-10 max-h-[74%] max-w-[92%] object-contain drop-shadow-[0_2px_6px_rgb(43_36_29_/_0.14)]"
          />
          <span className="relative z-10 mt-1.5 text-xs font-medium text-[var(--ink-muted)] tabular-nums drop-shadow-[0_1px_1px_rgb(251_248_240_/_0.92)]">
            {playerCount} 位玩家
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className={`relative ${outerSizeClass}`}>
        <CrystalMistOverlay hovered={hovered} part="halo" />
        <div
          className="pointer-events-auto relative z-10 flex size-full flex-col items-center justify-center overflow-hidden rounded-full text-center ring-1 ring-[#6b543b]/45 shadow-[0_6px_18px_rgb(43_36_29_/_0.15)]"
          data-testid="round-table-center-disc"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <img
            src={tableCenterDiscUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full scale-[1.01] object-cover select-none"
          />
          <CrystalMistOverlay hovered={hovered} part="mist" />
          <div className="relative z-10 flex w-full flex-col items-center justify-center px-[18%]">
            <div className="font-manuscript line-clamp-2 max-w-full break-words text-sm leading-snug font-semibold text-[var(--ink)] sm:text-base">
              {scriptName}
            </div>
            <span
              aria-hidden="true"
              className="my-1.5 h-px w-8 bg-[var(--brass)]/60"
            />
            <div className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
              {playerCount} 位玩家
            </div>
          </div>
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
  liveStatus,
  customStatusColors,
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
  liveStatus?: PlayerLiveStatus
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>
  selected: boolean
  showSeat: boolean
  tokenWidth: string
  iconSize: number
  style: CSSProperties
  onClick: () => void
}) {
  const motionOn = useMotionEnabled()
  const dead = Boolean(liveStatus?.dead)
  const alignmentColor = toParchmentMentionInk(
    resolvePlayerMentionColor(
      trueRole,
      defaultAlignmentForFaction(trueRole?.faction),
    ),
  )
  const pillItems: StatusPillItem[] = buildStatusPillItems(
    liveStatus,
    customStatusColors,
  )
  const visiblePills = pillItems.slice(0, 2)
  const extraCount = Math.max(0, pillItems.length - visiblePills.length)
  const statusTitleSuffix =
    pillItems.length > 0
      ? ` · 状态：${pillItems.map((p) => p.label).join('、')}`
      : ''

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      title={`${player.name} · ${roleLabel}${dead ? ' · 已死亡' : ''}${statusTitleSuffix}`}
      // Selection = outer container border only. Keep RoleIcon parchment disc untouched.
      className={`absolute z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-0.5 rounded border bg-[var(--bg-elevated)]/92 px-1.5 py-1.5 text-center shadow-xs transition active:scale-95 ${
        selected
          ? 'border-[var(--brass)] ring-2 ring-[var(--brass)]/35 shadow-sm'
          : 'border-[var(--line)] hover:border-[var(--line-ornament)]'
      }`}
      style={{ ...style, width: tokenWidth, minHeight: 68 }}
    >
      {showSeat && (
        <span className="absolute -top-1.5 -left-1.5 z-20 inline-flex size-4 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-rail)] text-[9px] font-semibold text-[var(--ink)] tabular-nums">
          {player.seatIndex + 1}
        </span>
      )}
      <span
        className={`relative inline-flex items-center justify-center ${
          dead ? 'opacity-70 saturate-75' : ''
        }`}
      >
        <RoleIcon
          role={role}
          badgeRole={overrideRole}
          size={iconSize}
          className={overrideRole ? 'mb-0.5' : undefined}
          seatLabel={showSeat ? player.seatIndex + 1 : undefined}
        />
        <ShroudDropOverlay
          dead={dead}
          size={iconSize <= 36 ? 'sm' : 'md'}
          topClass="-top-1.5"
        />
      </span>
      <span
        className={`w-full truncate text-[11px] font-semibold leading-tight text-[var(--ink)] ${
          dead ? 'opacity-70' : ''
        }`}
        style={alignmentColor ? { color: alignmentColor } : undefined}
      >
        {player.name}
      </span>
      <span
        className={`w-full truncate text-[10px] leading-tight text-[var(--ink-muted)] ${
          dead ? 'opacity-70' : ''
        }`}
        style={alignmentColor ? { color: alignmentColor } : undefined}
      >
        {roleLabel}
      </span>
      {pillItems.length > 0 && (
        <span className="mt-0.5 flex max-w-full flex-wrap items-center justify-center gap-0.5">
          <AnimatePresence>
            {visiblePills.map((item) => (
              <motion.span
                key={item.key}
                layout="position"
                style={item.pillStyle}
                initial={motionOn ? { opacity: 0, scale: 0.72, y: 3 } : false}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  motionOn
                    ? {
                        opacity: 0,
                        scale: 0.78,
                        transition: { duration: 0.14, ease: MOTION_EASE },
                      }
                    : { opacity: 0, transition: { duration: 0 } }
                }
                transition={motionOn ? NARRATIVE_SPRING.statusPill : { duration: 0 }}
                className="max-w-[3.4rem] truncate rounded border px-1 py-px text-[8px] font-medium leading-none"
              >
                {item.label}
              </motion.span>
            ))}
          </AnimatePresence>
          {extraCount > 0 && (
            <span className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-px text-[8px] leading-none text-[var(--ink-muted)]">
              +{extraCount}
            </span>
          )}
        </span>
      )}
    </button>
  )
}
