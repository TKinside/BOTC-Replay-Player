import { Fragment, memo, useMemo } from 'react'
import type { RoleDef } from '@/domain'
import {
  formatPlayerPlain,
  logMentionColor,
  parseLogText,
  resolveOfficialSpecialRoleName,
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
import { parseStructuredList } from '@/lib/structuredListFormat'
import { useLocale } from '../hooks/useLocale'
import { toParchmentMentionInk } from '../lib/factionColor'
import { statusColorToPillStyle } from '../lib/statusBadgeStyle'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'

const CUSTOM_ABILITY_INK = '#92400e'

type PlayerDeathState = 'dead' | 'fake-dead' | 'living-corpse'

type LiveStatusWithDeathVariants = PlayerLiveStatus & {
  fakeDead?: boolean
  livingCorpse?: boolean
}

function resolveDeathState(
  status?: PlayerLiveStatus,
): PlayerDeathState | undefined {
  const s = status as LiveStatusWithDeathVariants | undefined
  if (!s) return undefined
  if (s.dead) return 'dead'
  if (s.fakeDead) return 'fake-dead'
  if (s.livingCorpse) return 'living-corpse'
  return undefined
}

const FAKE_DEAD_TAG_COLOR: StatusColorSpec = {
  text: '#7c5a2a',
  bg: 'rgba(139, 94, 26, 0.10)',
  border: 'rgba(139, 94, 26, 0.36)',
  activeText: '#66471c',
  activeBg: 'rgba(139, 94, 26, 0.16)',
  activeBorder: 'rgba(139, 94, 26, 0.56)',
}

const LIVING_CORPSE_TAG_COLOR: StatusColorSpec = {
  text: '#7c2d52',
  bg: 'rgba(124, 45, 82, 0.10)',
  border: 'rgba(124, 45, 82, 0.38)',
  activeText: '#641f40',
  activeBg: 'rgba(124, 45, 82, 0.16)',
  activeBorder: 'rgba(124, 45, 82, 0.56)',
}

function DeathVariantShroudIcon({
  variant,
  title,
}: {
  variant: 'fake-dead' | 'living-corpse'
  title: string
}) {
  if (variant === 'fake-dead') {
    return (
      <svg
        data-testid="fake-dead-shroud-badge"
        role="img"
        aria-label={title}
        width={11}
        height={16}
        viewBox="0 0 36 52"
        fill="none"
        className="pointer-events-none shrink-0 select-none"
      >
        <path
          d="M3 1.5h30l1 9.5H2L3 1.5Z"
          fill="rgba(139, 94, 26, 0.12)"
          stroke="#7c5a2a"
          strokeWidth="2.2"
          strokeDasharray="4 2.8"
          strokeLinejoin="round"
        />
        <path
          d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
          fill="rgba(246, 241, 229, 0.45)"
          stroke="#7c5a2a"
          strokeWidth="2.4"
          strokeDasharray="4.5 3"
          strokeLinejoin="round"
        />
        <circle
          cx="18"
          cy="24.5"
          r="5"
          stroke="#8B5E1A"
          strokeWidth="2"
          strokeDasharray="3 2"
        />
      </svg>
    )
  }
  return (
    <svg
      data-testid="living-corpse-shroud-badge"
      role="img"
      aria-label={title}
      width={11}
      height={16}
      viewBox="0 0 36 52"
      fill="none"
      className="pointer-events-none shrink-0 select-none drop-shadow-[0_1px_1.5px_rgb(76_29_61_/_0.35)]"
    >
      <path
        d="M3 1.5h30l1 9.5H2L3 1.5Z"
        fill="#6b2147"
        stroke="#4a102b"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path
        d="M2.5 11h31v38.5L18 37.8 2.5 49.5V11Z"
        fill="#4c1d3d"
        stroke="#8e2236"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M11 20.5 25 31.5M25 20.5 11 31.5"
        stroke="#f3d4e3"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity="0.9"
      />
    </svg>
  )
}

type InlineLogToken =
  | { kind: 'plain'; text: string }
  | { kind: 'claim'; text: string }
  | { kind: 'proxy'; text: string }
  | { kind: 'status'; verbPrefix: string; label: string; suffix: string }

const INLINE_LOG_BADGE_RE =
  /(【声称】|\[Claimed\])|(【代报】|\[Proxy\])|(获得(?:以下)?状态|解除(?:以下)?状态)([：:]\s*)【([^】]+)】|(解除)「([^」]+)」(状态)|(gained status|cleared status)([：:]\s*)\[([^\]]+)\]|(cleared status)(\s+)"([^"]+)"/gi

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
    } else if (m[2]) {
      tokens.push({ kind: 'proxy', text: m[2] })
    } else if (m[3] && m[5]) {
      tokens.push({
        kind: 'status',
        verbPrefix: `${m[3]}${m[4] ?? ''}`,
        label: m[5].trim(),
        suffix: '',
      })
    } else if (m[6] && m[7]) {
      tokens.push({
        kind: 'status',
        verbPrefix: m[6],
        label: m[7].trim(),
        suffix: m[8] ?? '',
      })
    } else if (m[9] && m[11]) {
      tokens.push({
        kind: 'status',
        verbPrefix: `${m[9]}${m[10] ?? ''}`,
        label: m[11].trim(),
        suffix: '',
      })
    } else if (m[12] && m[14]) {
      tokens.push({
        kind: 'status',
        verbPrefix: `${m[12]}${m[13] ?? ''}`,
        label: m[14].trim(),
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

function InlineEventSegments({
  text,
  roles,
  players,
  playerStatuses,
  customStatusColors,
  iconSize,
  style,
  maskPlayerRoles,
}: {
  text: string
  roles: readonly RoleDef[]
  players: readonly PlayerWithAlignment[]
  playerStatuses?: ReadonlyMap<string, PlayerLiveStatus>
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>
  iconSize: number
  style: LogDisplayStyleConfig
  maskPlayerRoles: boolean
}) {
  const { locale, t } = useLocale()
  const segments = useMemo(
    () => parseLogText(text, { roles, players }),
    [text, roles, players],
  )
  return (
    <>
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
                if (tok.kind === 'proxy') {
                  return (
                    <span
                      key={`px-${k}`}
                      data-testid="log-proxy-tag"
                      className="mx-0.5 inline-flex items-center rounded-[2px] border border-[#8B5E1A]/40 bg-[#8B5E1A]/[0.10] px-1 py-px text-[0.92em] font-semibold leading-none text-[#8B5E1A]"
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
          const specialName =
            seg.role.source === 'official' &&
            (seg.role.faction === 'fabled' || seg.role.faction === 'loric')
              ? resolveOfficialSpecialRoleName(seg.role.id, locale)
              : undefined
          const roleDisplayName = specialName ?? localizeRoleName(seg.role, locale)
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
        const rawDeathState = resolveDeathState(liveStatus)
        const effectiveDeathState =
          style.deathMarkerStyle === 'none' ? undefined : rawDeathState
        const isTrueDead = effectiveDeathState === 'dead'
        const showShroud =
          Boolean(effectiveDeathState) &&
          style.deathMarkerStyle === 'shroud-and-strike'
        const gainedAbilityTags =
          !maskPlayerRoles && style.showPlayerStatusTags
            ? resolveGainedAbilityTags(seg.player.gainedAbilities, roles, locale)
            : []
        const gainedAbilitySummary =
          gainedAbilityTags.length > 0
            ? `【${gainedAbilityTags.map((tag) => tag.label).join(' ')}】`
            : ''
        const baseStatusTags = style.showPlayerStatusTags
          ? formatPlayerStatusTags(liveStatus, customStatusColors, locale)
          : []
        const statusTags: ColoredStatusTag[] = baseStatusTags.slice()
        if (
          effectiveDeathState === 'fake-dead' &&
          !statusTags.some((tag) => tag.label === '假死' || tag.label === 'Fake Dead')
        ) {
          statusTags.unshift({
            key: 'death-variant:fake-dead',
            label: locale === 'en' ? 'Fake Dead' : '假死',
            color: FAKE_DEAD_TAG_COLOR,
          })
        } else if (
          effectiveDeathState === 'living-corpse' &&
          !statusTags.some(
            (tag) => tag.label === '活尸' || tag.label === 'Living Corpse',
          )
        ) {
          statusTags.unshift({
            key: 'death-variant:living-corpse',
            label: locale === 'en' ? 'Living Corpse' : '活尸',
            color: LIVING_CORPSE_TAG_COLOR,
          })
        }
        const statusSummary =
          statusTags.length > 0
            ? `[${statusTags.map((tag) => tag.label).join(' ')}]`
            : ''
        const deathTitleSuffix =
          effectiveDeathState === 'dead'
            ? t('composer:logText.deadTag')
            : effectiveDeathState === 'fake-dead'
              ? locale === 'en'
                ? ' (Fake Dead)'
                : '（假死）'
              : effectiveDeathState === 'living-corpse'
                ? locale === 'en'
                  ? ' (Living Corpse)'
                  : '（活尸）'
                : ''
        const renderShroud = () => {
          if (!showShroud || !effectiveDeathState) return null
          if (effectiveDeathState === 'dead') {
            return <ShroudBadge size="inline" className="shrink-0" />
          }
          return (
            <DeathVariantShroudIcon
              variant={effectiveDeathState}
              title={
                effectiveDeathState === 'fake-dead'
                  ? locale === 'en'
                    ? 'Fake Dead (Alive in Grimoire, Dead in Square)'
                    : '假死（真实存活 · 广场显死）'
                  : locale === 'en'
                    ? 'Living Corpse (Dead in Grimoire, Alive in Square)'
                    : '活尸（真实死亡 · 广场显活）'
              }
            />
          )
        }

        if (!displayRole) {
          if (
            !effectiveDeathState &&
            gainedAbilityTags.length === 0 &&
            statusTags.length === 0
          ) {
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
          const plainTitle = `${seg.player.name}${gainedAbilitySummary}${deathTitleSuffix}${
            statusSummary ? ` ${statusSummary}` : ''
          }`
          return (
            <span
              key={`p-${i}-${seg.player.id}`}
              className="inline-flex items-center gap-0.5 align-middle font-medium"
              style={color ? { color } : undefined}
              title={plainTitle}
            >
              {renderShroud()}
              <span
                data-dead-player-label={isTrueDead ? 'true' : undefined}
                data-death-state={effectiveDeathState}
                className={isTrueDead ? 'line-through decoration-[1.5px]' : undefined}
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
        const fullTitle = `${label}${gainedAbilitySummary}${deathTitleSuffix}${
          statusSummary ? ` ${statusSummary}` : ''
        }`
        return (
          <span
            key={`p-${i}-${seg.player.id}`}
            className="inline-flex items-center gap-0.5 align-middle font-medium"
            style={color ? { color } : undefined}
            title={fullTitle}
          >
            {renderShroud()}
            {style.showInlineRoleIcons && (
              <RoleIcon role={displayRole} size={iconSize} className="mx-px" />
            )}
            <span
              data-dead-player-label={isTrueDead ? 'true' : undefined}
              data-death-state={effectiveDeathState}
              className={isTrueDead ? 'line-through decoration-[1.5px]' : undefined}
            >
              {label}
            </span>
            <GainedAbilityBracket tags={gainedAbilityTags} />
            <StatusTagBracket tags={statusTags} />
          </span>
        )
      })}
    </>
  )
}

/**
 * Renders event log text:
 * - `@角色名` / `@@roleId` → role icon + role name (mineral-ink faction-colored)
 * - `@#playerId` / bare player name → optional death shroud (3-state) +
 *   role icon + `name(role)` + optional `【获得的能力】` + optional `[状态1 状态2]`
 * - Homogeneous multi-item pairings / multi-role ability lines → 3-column aligned grid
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
  const style = useMemo(
    () => normalizeLogDisplayStyle(displayStyle),
    [displayStyle],
  )
  const structured = useMemo(() => parseStructuredList(text), [text])

  if (structured) {
    return (
      <div
        data-testid="structured-event-list"
        data-structured-kind={structured.kind}
        className="flex flex-col gap-1"
      >
        {structured.headerText && (
          <div
            data-testid="structured-event-header"
            className="whitespace-pre-wrap break-words"
          >
            <InlineEventSegments
              text={structured.headerText}
              roles={roles}
              players={players}
              playerStatuses={playerStatuses}
              customStatusColors={customStatusColors}
              iconSize={iconSize}
              style={style}
              maskPlayerRoles={maskPlayerRoles}
            />
          </div>
        )}
        <div
          data-testid="structured-event-grid"
          className="grid items-baseline gap-x-2 gap-y-1 border-l-2 border-[var(--brass)]/45 pl-2.5"
          style={{
            gridTemplateColumns:
              'minmax(0, max-content) max-content minmax(0, 1fr)',
          }}
        >
          {structured.rows.map((row, idx) => (
            <Fragment key={`sr-${idx}`}>
              <div
                data-testid="structured-row-left"
                className="min-w-0 max-w-[16rem] break-words sm:max-w-[20rem]"
              >
                <InlineEventSegments
                  text={row.leftText}
                  roles={roles}
                  players={players}
                  playerStatuses={playerStatuses}
                  customStatusColors={customStatusColors}
                  iconSize={iconSize}
                  style={style}
                  maskPlayerRoles={maskPlayerRoles}
                />
              </div>
              <div
                data-testid="structured-row-connector"
                className="shrink-0 whitespace-nowrap text-[0.92em] text-[var(--ink-muted)]"
              >
                <InlineEventSegments
                  text={row.connectorText}
                  roles={roles}
                  players={players}
                  playerStatuses={playerStatuses}
                  customStatusColors={customStatusColors}
                  iconSize={iconSize}
                  style={style}
                  maskPlayerRoles={maskPlayerRoles}
                />
              </div>
              <div
                data-testid="structured-row-right"
                className="min-w-0 break-words"
              >
                <InlineEventSegments
                  text={row.rightText}
                  roles={roles}
                  players={players}
                  playerStatuses={playerStatuses}
                  customStatusColors={customStatusColors}
                  iconSize={iconSize}
                  style={style}
                  maskPlayerRoles={maskPlayerRoles}
                />
              </div>
            </Fragment>
          ))}
        </div>
        {structured.footerText && (
          <div
            data-testid="structured-event-footer"
            className="whitespace-pre-wrap break-words"
          >
            <InlineEventSegments
              text={structured.footerText}
              roles={roles}
              players={players}
              playerStatuses={playerStatuses}
              customStatusColors={customStatusColors}
              iconSize={iconSize}
              style={style}
              maskPlayerRoles={maskPlayerRoles}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <span className="whitespace-pre-wrap break-words">
      <InlineEventSegments
        text={text}
        roles={roles}
        players={players}
        playerStatuses={playerStatuses}
        customStatusColors={customStatusColors}
        iconSize={iconSize}
        style={style}
        maskPlayerRoles={maskPlayerRoles}
      />
    </span>
  )
})
