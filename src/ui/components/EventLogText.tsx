import type { RoleDef } from '@/domain'
import {
  formatPlayerPlain,
  logMentionColor,
  parseLogText,
  resolvePlayerMentionColor,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose'
import {
  formatPlayerStatusTags,
  type PlayerLiveStatus,
} from '@/lib/playerStatusSync'
import {
  resolveGainedAbilityTags,
  type GainedAbilityDisplayTag,
} from '@/lib/playerTimeline'
import type { ColoredStatusTag, StatusColorSpec } from '@/lib/statusColors'
import { toParchmentMentionInk } from '../lib/factionColor'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

const CUSTOM_ABILITY_INK = '#92400e'

function GainedAbilityBracket({
  tags,
}: {
  tags: readonly GainedAbilityDisplayTag[]
}) {
  if (tags.length === 0) return null
  return (
    <span
      data-testid="player-gained-ability-bracket"
      className="text-[0.88em] font-medium text-[var(--ink-muted)]"
    >
      【
      {tags.map((tag, idx) => {
        const inkColor = tag.role
          ? toParchmentMentionInk(logMentionColor(tag.role.faction))
          : CUSTOM_ABILITY_INK
        return (
          <span key={tag.key}>
            {idx > 0 ? ' ' : ''}
            <span
              data-testid={`player-gained-ability-tag-${tag.label}`}
              style={inkColor ? { color: inkColor } : undefined}
            >
              {tag.label}
            </span>
          </span>
        )
      })}
      】
    </span>
  )
}

function StatusTagBracket({
  tags,
}: {
  tags: readonly ColoredStatusTag[]
}) {
  if (tags.length === 0) return null
  return (
    <span
      data-testid="player-status-bracket"
      className="text-[0.88em] font-medium text-[var(--ink-muted)]"
    >
      [
      {tags.map((tag, idx) => (
        <span key={tag.key}>
          {idx > 0 ? ' ' : ''}
          <span
            data-testid={`player-status-tag-${tag.label}`}
            style={{ color: tag.color.text }}
          >
            {tag.label}
          </span>
        </span>
      ))}
      ]
    </span>
  )
}

/**
 * Renders event log text:
 * - `@角色名` → role icon + role name (mineral-ink faction-colored)
 * - `@#playerId` / bare player name → optional death shroud (before role icon) +
 *   role icon + `name(role)` + optional `【获得的能力】` + optional `[状态1 状态2]`
 */
export function EventLogText({
  text,
  roles,
  players,
  playerStatuses,
  customStatusColors,
  iconSize = 16,
}: {
  text: string
  roles: readonly RoleDef[]
  players: readonly PlayerWithAlignment[]
  playerStatuses?: ReadonlyMap<string, PlayerLiveStatus>
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>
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
        const gainedAbilityTags = resolveGainedAbilityTags(
          seg.player.gainedAbilities,
          roles,
        )
        const gainedAbilitySummary =
          gainedAbilityTags.length > 0
            ? `【${gainedAbilityTags.map((t) => t.label).join(' ')}】`
            : ''
        const statusTags = formatPlayerStatusTags(
          liveStatus,
          customStatusColors,
        )
        const statusSummary =
          statusTags.length > 0
            ? `[${statusTags.map((t) => t.label).join(' ')}]`
            : ''

        if (!displayRole) {
          if (!isDead && gainedAbilityTags.length === 0 && statusTags.length === 0) {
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
          const plainTitle = `${seg.player.name}${gainedAbilitySummary}${
            isDead ? ' · 已死亡' : ''
          }${statusSummary ? ` ${statusSummary}` : ''}`
          return (
            <span
              key={`p-${i}-${seg.player.id}`}
              className="inline-flex items-center gap-0.5 align-middle font-medium"
              style={color ? { color } : undefined}
              title={plainTitle}
            >
              {isDead && <ShroudBadge size="inline" className="shrink-0" />}
              <span
                data-dead-player-label={isDead ? 'true' : undefined}
                className={isDead ? 'line-through decoration-[1.5px]' : undefined}
              >
                {seg.player.name}
              </span>
              <GainedAbilityBracket tags={gainedAbilityTags} />
              <StatusTagBracket tags={statusTags} />
            </span>
          )
        }
        const label = formatPlayerPlain(seg.player, seg.role, seg.overrideRole)
        const fullTitle = `${label}${gainedAbilitySummary}${
          isDead ? ' · 已死亡' : ''
        }${statusSummary ? ` ${statusSummary}` : ''}`
        return (
          <span
            key={`p-${i}-${seg.player.id}`}
            className="inline-flex items-center gap-0.5 align-middle font-medium"
            style={color ? { color } : undefined}
            title={fullTitle}
          >
            {isDead && <ShroudBadge size="inline" className="shrink-0" />}
            <RoleIcon role={displayRole} size={iconSize} className="mx-px" />
            <span
              data-dead-player-label={isDead ? 'true' : undefined}
              className={isDead ? 'line-through decoration-[1.5px]' : undefined}
            >
              {label}
            </span>
            <GainedAbilityBracket tags={gainedAbilityTags} />
            <StatusTagBracket tags={statusTags} />
          </span>
        )
      })}
    </span>
  )
}
