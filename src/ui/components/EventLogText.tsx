import type { RoleDef } from '@/domain'
import {
  formatPlayerPlain,
  logMentionColor,
  parseLogText,
  resolvePlayerMentionColor,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose'
import {
  formatPlayerStatusBracket,
  type PlayerLiveStatus,
} from '@/lib/playerStatusSync'
import { toParchmentMentionInk } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

/**
 * Renders event log text:
 * - `@角色名` → role icon + role name (mineral-ink faction-colored)
 * - `@#playerId` / bare player name → optional death shroud (before role icon) +
 *   role icon + `name(role)` + optional `[状态1 状态2]` anomaly bracket at tail
 */
export function EventLogText({
  text,
  roles,
  players,
  playerStatuses,
  iconSize = 16,
}: {
  text: string
  roles: readonly RoleDef[]
  players: readonly PlayerWithAlignment[]
  playerStatuses?: ReadonlyMap<string, PlayerLiveStatus>
  iconSize?: number
}) {
  const segments = parseLogText(text, { roles, players })
  return (
    <span className="whitespace-pre-wrap break-words">
      {segments.map((seg, i) => {
        if (seg.kind === 'text') {
          if (seg.color) {
            return (
              <span
                key={`t-${i}`}
                className="font-medium"
                style={{ color: seg.color }}
              >
                {seg.value}
              </span>
            )
          }
          return <span key={`t-${i}`}>{seg.value}</span>
        }
        if (seg.kind === 'role') {
          const color = toParchmentMentionInk(logMentionColor(seg.role.faction))
          return (
            <span
              key={`r-${i}-${seg.role.id}`}
              className="inline-flex items-center gap-0.5 align-middle font-medium"
              style={color ? { color } : undefined}
              title={seg.role.name}
            >
              <RoleIcon role={seg.role} size={iconSize} className="mx-px" />
              <span>{seg.role.name}</span>
            </span>
          )
        }
        // player
        const displayRole = seg.role ?? seg.overrideRole
        const trueRole = seg.overrideRole ?? seg.role
        const color = toParchmentMentionInk(
          resolvePlayerMentionColor(
            trueRole,
            seg.player.alignment,
            seg.player.alignmentColor,
          ),
        )
        const liveStatus = playerStatuses?.get(seg.player.id)
        const isDead = Boolean(liveStatus?.dead)
        const statusBracket = formatPlayerStatusBracket(liveStatus)

        if (!displayRole) {
          if (!isDead && !statusBracket) {
            return (
              <span
                key={`p-${i}-${seg.player.id}`}
                className="font-medium"
                style={color ? { color } : undefined}
              >
                {seg.player.name}
              </span>
            )
          }
          const plainTitle = `${seg.player.name}${isDead ? ' · 已死亡' : ''}${
            statusBracket ? ` ${statusBracket}` : ''
          }`
          return (
            <span
              key={`p-${i}-${seg.player.id}`}
              className="inline-flex items-center gap-0.5 align-middle font-medium"
              style={color ? { color } : undefined}
              title={plainTitle}
            >
              {isDead && <ShroudBadge size="inline" className="shrink-0" />}
              <span>{seg.player.name}</span>
              {statusBracket && (
                <span
                  data-testid="player-status-bracket"
                  className="text-[0.88em] font-normal text-[var(--ink-muted)]"
                >
                  {statusBracket}
                </span>
              )}
            </span>
          )
        }
        const label = formatPlayerPlain(seg.player, seg.role, seg.overrideRole)
        const fullTitle = `${label}${isDead ? ' · 已死亡' : ''}${
          statusBracket ? ` ${statusBracket}` : ''
        }`
        return (
          <span
            key={`p-${i}-${seg.player.id}`}
            className="inline-flex items-center gap-0.5 align-middle font-medium"
            style={color ? { color } : undefined}
            title={fullTitle}
          >
            {isDead && <ShroudBadge size="inline" className="shrink-0" />}
            <RoleIcon role={displayRole} size={iconSize} className="mx-px" />
            <span>{label}</span>
            {statusBracket && (
              <span
                data-testid="player-status-bracket"
                className="text-[0.88em] font-normal text-[var(--ink-muted)]"
              >
                {statusBracket}
              </span>
            )}
          </span>
        )
      })}
    </span>
  )
}
