import type { RoleDef } from '@/domain'
import {
  formatPlayerPlain,
  logMentionColor,
  parseLogText,
  resolvePlayerMentionColor,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose'
import { toParchmentMentionInk } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'

/**
 * Renders event log text:
 * - `@角色名` → role icon + role name (mineral-ink faction-colored)
 * - `@#playerId` / bare player name → role icon + `name(role)` when assigned;
 *   plain name only when unassigned (still tinted if alignment is known)
 */
export function EventLogText({
  text,
  roles,
  players,
  iconSize = 16,
}: {
  text: string
  roles: readonly RoleDef[]
  players: readonly PlayerWithAlignment[]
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
        if (!displayRole) {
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
        const label = formatPlayerPlain(seg.player, seg.role, seg.overrideRole)
        return (
          <span
            key={`p-${i}-${seg.player.id}`}
            className="inline-flex items-center gap-0.5 align-middle font-medium"
            style={color ? { color } : undefined}
            title={label}
          >
            <RoleIcon role={displayRole} size={iconSize} className="mx-px" />
            <span>{label}</span>
          </span>
        )
      })}
    </span>
  )
}
