import { memo, useMemo } from 'react'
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
import {
  GROUP_HIGHLIGHT_UI_COLOR,
  splitGroupHighlightedText,
} from '@/lib/groupHighlight'
import { localizeRoleName } from '@/lib/roleLocalization'
import {
  resolveCustomStatusColor,
  type ColoredStatusTag,
  type StatusColorSpec,
} from '@/lib/statusColors'
import {
  normalizeLogDisplayStyle,
  type LogDisplayStyleConfig,
} from '@/lib/exportStyle'
import { useLocale } from '../hooks/useLocale'
import { toParchmentMentionInk } from '../lib/factionColor'
import { statusColorToPillStyle } from '../lib/statusBadgeStyle'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

const CUSTOM_ABILITY_INK = '#92400e'

type InlineLogToken =
  | { kind: 'plain'; text: string }
  | { kind: 'claim'; text: string }
  | { kind: 'status'; verbPrefix: string; label: string; suffix: string }

const INLINE_LOG_BADGE_RE =
  /(【声称】|\[Claimed\])|(获得(?:以下)?状态|解除(?:以下)?状态)([：:]\s*)【([^】]+)】|(解除)「([^」]+)」(状态)|(gained status|cleared status)([：:]\s*)\[([^\]]+)\]|(cleared status)(\s+)"([^"]+)"/gi

function splitInlineLogBadges(text: string): InlineLogToken[] {
  const tokens: InlineLogToken[] = []
  let lastIdx = 0
  INLINE_LOG_BADGE_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = INLINE_LOG_BADGE_RE.exec(text)) !== null) {
    if (m.index > lastIdx) {
      tokens.push({ kind: 'plain', text: text.slice(lastIdx, m.index) })
    }
    if (m[1]) {
      tokens.push({ kind: 'claim', text: m[1] })
    } else if (m[2] && m[4]) {
      tokens.push({
        kind: 'status',
        verbPrefix: `${m[2]}${m[3] ?? ''}`,
        label: m[4].trim(),
        suffix: '',
      })
    } else if (m[5] && m[6]) {
      tokens.push({
        kind: 'status',
        verbPrefix: m[5],
        label: m[6].trim(),
        suffix: m[7] ?? '',
      })
    } else if (m[8] && m[10]) {
      tokens.push({
        kind: 'status',
        verbPrefix: `${m[8]}${m[9] ?? ''}`,
        label: m[10].trim(),
        suffix: '',
      })
    } else if (m[11] && m[13]) {
      tokens.push({
        kind: 'status',
        verbPrefix: `${m[11]}${m[12] ?? ''}`,
        label: m[13].trim(),
        suffix: '',
      })
    } else {
      tokens.push({ kind: 'plain', text: m[0] })
    }
    lastIdx = m.index + m[0].length
  }
  if (lastIdx < text.length) {
    tokens.push({ kind: 'plain', text: text.slice(lastIdx) })
  }
  return tokens
}

function PlainTextWithGroupHighlight({ text }: { text: string }) {
  const pieces = splitGroupHighlightedText(text)
  if (pieces.length === 1 && !pieces[0]!.highlight) {
    return <>{text}</>
  }
  return (
    <>
      {pieces.map((piece, j) =>
        piece.highlight ? (
          <span
            key={`gh-${j}`}
            className="font-medium"
            style={{ color: GROUP_HIGHLIGHT_UI_COLOR[piece.highlight] }}
          >
            {piece.text}
          </span>
        ) : (
          <span key={`gp-${j}`}>{piece.text}</span>
        ),
      )}
    </>
  )
}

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
export const EventLogText = memo(function EventLogText({
  text,
  roles,
  players,
  playerStatuses,
  customStatusColors,
  iconSize = 16,
  displayStyle,
  maskPlayerRoles = false,
}: {
  text: string
  roles: readonly RoleDef[]
  players: readonly PlayerWithAlignment[]
  playerStatuses?: ReadonlyMap<string, PlayerLiveStatus>
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>
  iconSize?: number
  displayStyle?: Partial<LogDisplayStyleConfig>
  maskPlayerRoles?: boolean
}) {
  const { locale, t } = useLocale()
  const style = useMemo(
    () => normalizeLogDisplayStyle(displayStyle),
    [displayStyle],
  )
  const segments = useMemo(
    () => parseLogText(text, { roles, players }),
    [text, roles, players],
  )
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
          const inlineTokens = splitInlineLogBadges(seg.value)
          if (inlineTokens.length === 1 && inlineTokens[0]!.kind === 'plain') {
            return (
              <span key={`t-${i}`}>
                <PlainTextWithGroupHighlight text={seg.value} />
              </span>
            )
          }
          return (
            <span key={`t-${i}`}>
              {inlineTokens.map((tok, k) => {
                if (tok.kind === 'claim') {
                  return (
                    <span
                      key={`cl-${k}`}
                      data-testid="log-claim-tag"
                      className="mx-0.5 inline-flex items-center rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--crystal)]/[0.08] px-1 py-px text-[0.92em] font-semibold leading-none text-[var(--crystal)]"
                    >
                      {tok.text}
                    </span>
                  )
                }
                if (tok.kind === 'status') {
                  return (
                    <span key={`cs-${k}`}>
                      <span className="font-medium text-[var(--ink)]">
                        {tok.verbPrefix}
                      </span>
                      <span
                        data-testid={`log-custom-status-tag-${tok.label}`}
                        style={statusColorToPillStyle(
                          resolveCustomStatusColor(tok.label, customStatusColors),
                        )}
                        className="mx-0.5 inline-flex items-center rounded-[2px] border px-1 py-px text-[0.9em] font-semibold leading-tight"
                      >
                        {tok.label}
                      </span>
                      {tok.suffix ? (
                        <span className="font-medium text-[var(--ink)]">
                          {tok.suffix}
                        </span>
                      ) : null}
                    </span>
                  )
                }
                return (
                  <PlainTextWithGroupHighlight key={`pl-${k}`} text={tok.text} />
                )
              })}
            </span>
          )
        }
        if (seg.kind === 'role') {
          const color = toParchmentMentionInk(logMentionColor(seg.role.faction))
          const roleDisplayName = localizeRoleName(seg.role, locale)
          if (!style.showInlineRoleIcons) {
            return (
              <span
                key={`r-${i}-${seg.role.id}`}
                className="font-medium"
                style={color ? { color } : undefined}
                title={roleDisplayName}
              >
                {roleDisplayName}
              </span>
            )
          }
          return (
            <span
              key={`r-${i}-${seg.role.id}`}
              className="inline-flex items-center gap-0.5 align-middle font-medium"
              style={color ? { color } : undefined}
              title={roleDisplayName}
            >
              <RoleIcon role={seg.role} size={iconSize} className="mx-px" />
              <span>{roleDisplayName}</span>
            </span>
          )
        }
        // player
        const displayRole = maskPlayerRoles
          ? undefined
          : (seg.role ?? seg.overrideRole)
        const trueRole = maskPlayerRoles
          ? undefined
          : (seg.overrideRole ?? seg.role)
        const color = maskPlayerRoles
          ? undefined
          : toParchmentMentionInk(
              resolvePlayerMentionColor(
                trueRole,
                seg.player.alignment,
                seg.player.alignmentColor,
              ),
            )
        const liveStatus = playerStatuses?.get(seg.player.id)
        const rawDead = Boolean(liveStatus?.dead)
        const isDead = rawDead && style.deathMarkerStyle !== 'none'
        const showShroud = isDead && style.deathMarkerStyle === 'shroud-and-strike'
        const gainedAbilityTags =
          !maskPlayerRoles && style.showPlayerStatusTags
            ? resolveGainedAbilityTags(seg.player.gainedAbilities, roles, locale)
            : []
        const gainedAbilitySummary =
          gainedAbilityTags.length > 0
            ? `【${gainedAbilityTags.map((t) => t.label).join(' ')}】`
            : ''
        const statusTags = style.showPlayerStatusTags
          ? formatPlayerStatusTags(liveStatus, customStatusColors, locale)
          : []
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
            isDead ? t('composer:logText.deadTag') : ''
          }${statusSummary ? ` ${statusSummary}` : ''}`
          return (
            <span
              key={`p-${i}-${seg.player.id}`}
              className="inline-flex items-center gap-0.5 align-middle font-medium"
              style={color ? { color } : undefined}
              title={plainTitle}
            >
              {showShroud && <ShroudBadge size="inline" className="shrink-0" />}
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
        const label = formatPlayerPlain(
          seg.player,
          seg.role,
          seg.overrideRole,
          locale,
        )
        const fullTitle = `${label}${gainedAbilitySummary}${
          isDead ? t('composer:logText.deadTag') : ''
        }${statusSummary ? ` ${statusSummary}` : ''}`
        return (
          <span
            key={`p-${i}-${seg.player.id}`}
            className="inline-flex items-center gap-0.5 align-middle font-medium"
            style={color ? { color } : undefined}
            title={fullTitle}
          >
            {showShroud && <ShroudBadge size="inline" className="shrink-0" />}
            {style.showInlineRoleIcons && (
              <RoleIcon role={displayRole} size={iconSize} className="mx-px" />
            )}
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
})
