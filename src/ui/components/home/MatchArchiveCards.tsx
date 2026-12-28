import { memo } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import type { CustomAwardDef, Player, RoleDef } from '@/domain'
import type { AppLocale } from '@/i18n'
import {
  AWARD_TONE_PALETTE,
  groupMatchAwards,
  resolveMatchAwardDisplay,
} from '@/lib/customAwards'
import { localizeRoleDef } from '@/lib/roleLocalization'
import { resolveScriptVersion } from '@/lib/scriptVersioning'
import { isSampleMatch } from '@/lib/sampleMatch'
import { useLocale } from '../../hooks/useLocale'
import { AwardBadgeIcon } from '../AwardBadgeIcon'
import { RoleIcon } from '../RoleIcon'
import type { MatchStatusBadge } from '../../lib/matchStatusBadge'
import {
  extractLatestLogPreview,
  isMatchSummary,
  resolveCurrentPhaseLabel,
  resolveMatchListScriptName,
  resolveMatchListStatusBadge,
  type MatchListItem,
} from '../../lib/matchListUtils'
import {
  MOTION_DURATION,
  motionExitTransition,
  motionTransition,
  staggerDelay,
} from '../../lib/motionPrefs'
import { preloadRoute } from '../../lib/routePreload'

type PageTransitionHandler = (
  e: React.MouseEvent<HTMLAnchorElement>,
  to: string,
) => void

interface SeatRoleEntry {
  playerId: string
  role: RoleDef
}

function collectSeatRoles(
  match: MatchListItem,
  limit: number,
  locale: AppLocale,
): {
  items: SeatRoleEntry[]
  overflowCount: number
} {
  if (isMatchSummary(match)) {
    const items = match.seatRolePreviews.slice(0, limit).map((entry) => ({
      playerId: entry.playerId,
      role: localizeRoleDef(entry.role as RoleDef, locale),
    }))
    return {
      items,
      overflowCount: Math.max(0, match.assignedSeatCount - items.length),
    }
  }
  const roleById = new Map(
    match.script.roles.map((r) => [r.id, localizeRoleDef(r, locale)]),
  )
  const matched: SeatRoleEntry[] = []
  for (const player of match.players as readonly Player[]) {
    if (!player.roleId) continue
    const role = roleById.get(player.roleId)
    if (role) matched.push({ playerId: player.id, role })
  }
  return {
    items: matched.slice(0, limit),
    overflowCount: Math.max(0, matched.length - limit),
  }
}

function MatchAwardBadges({
  match,
  awards,
  limit,
}: {
  match: MatchListItem
  awards: readonly CustomAwardDef[]
  limit: number
}) {
  const { locale } = useLocale()
  let items: Array<{
    key: string
    name: string
    tone: CustomAwardDef['tone']
    icon: ReturnType<typeof resolveMatchAwardDisplay>['icon']
    playerName: string
    note?: string
  }>

  if (isMatchSummary(match)) {
    if (match.awardEntries.length === 0) return null
    const awardById = new Map(awards.map((a) => [a.id, a]))
    const orderById = new Map(awards.map((a, idx) => [a.id, idx]))
    const sorted = [...match.awardEntries].sort((a, b) => {
      const oa = orderById.get(a.awardId) ?? Number.MAX_SAFE_INTEGER
      const ob = orderById.get(b.awardId) ?? Number.MAX_SAFE_INTEGER
      if (oa !== ob) return oa - ob
      return a.seatNumber - b.seatNumber
    })
    items = sorted.map((entry) => {
      const resolved = resolveMatchAwardDisplay(entry, awardById)
      return {
        key: `${resolved.awardId}::${entry.playerId}`,
        name: resolved.name,
        tone: resolved.tone,
        icon: resolved.icon,
        playerName: entry.playerName,
        note: entry.note,
      }
    })
  } else {
    const groups = groupMatchAwards(match, awards, locale)
    if (groups.length === 0) return null
    items = groups.flatMap((group) =>
      group.recipients.map((rec) => ({
        key: `${group.awardId}::${rec.playerId}`,
        name: group.name,
        tone: group.tone,
        icon: group.icon,
        playerName: rec.playerName,
        note: rec.note,
      })),
    )
  }

  const visible = items.slice(0, limit)
  const overflow = Math.max(0, items.length - limit)

  return (
    <div
      data-testid="match-card-award-badges"
      className="flex flex-wrap items-center gap-1"
    >
      {visible.map((item) => {
        const style = AWARD_TONE_PALETTE[item.tone]
        return (
          <span
            key={item.key}
            title={item.note ? `${item.name} · ${item.playerName}：${item.note}` : `${item.name} · ${item.playerName}`}
            className="inline-flex max-w-44 items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              borderColor: style.border,
              backgroundColor: style.bg,
              color: style.ink,
            }}
          >
            <AwardBadgeIcon icon={item.icon} size={11} />
            <span className="truncate">{item.name}</span>
            <span className="opacity-70">·</span>
            <span className="truncate font-normal">{item.playerName}</span>
          </span>
        )
      })}
      {overflow > 0 ? (
        <span className="inline-flex items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] tabular-nums">
          +{overflow}
        </span>
      ) : null}
    </div>
  )
}

function MatchRoleRow({
  match,
  maxIcons,
  iconSize,
}: {
  match: MatchListItem
  maxIcons: number
  iconSize: number
}) {
  const { locale, t } = useLocale()
  const { items, overflowCount } = collectSeatRoles(match, maxIcons, locale)
  if (items.length === 0) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
        {t('home:card.unassignedRoles')}
      </span>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map(({ playerId, role }) => (
        <RoleIcon key={playerId} role={role} size={iconSize} />
      ))}
      {overflowCount > 0 ? (
        <span className="inline-flex h-6 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
          +{overflowCount}
        </span>
      ) : null}
    </div>
  )
}

function MatchQuickActions({
  matchId,
  hasEvents,
  pageTransition,
  onDelete,
  featured = false,
  isPublic = false,
  canTogglePublic = false,
  togglingPublic = false,
  onTogglePublic,
}: {
  matchId: string
  hasEvents: boolean
  pageTransition: PageTransitionHandler
  onDelete: () => void
  featured?: boolean
  isPublic?: boolean
  canTogglePublic?: boolean
  togglingPublic?: boolean
  onTogglePublic?: () => void
}) {
  const { t } = useLocale()
  const basePath = `/matches/${matchId}`
  const logPath = `${basePath}?tab=log`
  const replayPath = `${basePath}?tab=replay`
  const exportPath = `${basePath}?tab=export`
  const preloadEditor = () => preloadRoute(basePath)

  const btnPad = featured ? 'min-h-8 px-2.5 text-xs' : 'min-h-7 px-2 text-[11px]'
  const rowGap = featured ? 'gap-2' : 'gap-1'
  const groupGap = featured ? 'gap-1.5' : 'gap-1'

  return (
    <div
      className={`flex items-center justify-between border-t border-[var(--line)]/80 pt-2.5 ${rowGap} ${
        featured ? 'flex-wrap' : 'flex-wrap sm:flex-nowrap'
      }`}
    >
      <div className={`flex min-w-0 flex-wrap items-center ${groupGap} ${featured ? '' : 'sm:flex-nowrap'}`}>
        <Link
          to={basePath}
          onPointerEnter={preloadEditor}
          onFocus={preloadEditor}
          onClick={(e) => pageTransition(e, basePath)}
          className={`btn-secondary whitespace-nowrap ${btnPad} touch-manipulation`}
        >
          {t('home:actions.table')}
        </Link>
        <Link
          to={logPath}
          onPointerEnter={preloadEditor}
          onFocus={preloadEditor}
          onClick={(e) => pageTransition(e, logPath)}
          className={
            featured
              ? `inline-flex items-center justify-center rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--crystal)]/8 font-medium whitespace-nowrap text-[var(--crystal)] transition-colors hover:border-[var(--crystal)] hover:bg-[var(--crystal)]/14 ${btnPad} touch-manipulation`
              : `btn-secondary whitespace-nowrap text-[var(--crystal)] ${btnPad} touch-manipulation`
          }
        >
          {t('home:actions.log')}
        </Link>
        {hasEvents ? (
          <Link
            to={replayPath}
            data-testid="home-quick-replay"
            onPointerEnter={preloadEditor}
            onFocus={preloadEditor}
            onClick={(e) => pageTransition(e, replayPath)}
            className={`btn-secondary whitespace-nowrap ${btnPad} touch-manipulation`}
          >
            {t('home:actions.replay')}
          </Link>
        ) : null}
        <Link
          to={exportPath}
          onPointerEnter={preloadEditor}
          onFocus={preloadEditor}
          onClick={(e) => pageTransition(e, exportPath)}
          className={`btn-ghost border border-[var(--line)]/75 whitespace-nowrap ${btnPad} touch-manipulation`}
        >
          {t('home:actions.export')}
        </Link>
        {canTogglePublic && onTogglePublic ? (
          <button
            type="button"
            disabled={togglingPublic}
            data-testid="home-match-public-toggle"
            onClick={onTogglePublic}
            className={`rounded-[2px] border font-medium whitespace-nowrap transition-colors ${btnPad} touch-manipulation ${
              isPublic
                ? 'border-[var(--crystal)]/45 bg-[var(--crystal)]/10 text-[var(--crystal)] hover:border-[var(--crystal)]'
                : 'border-[var(--line)]/80 bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
            }`}
          >
            {togglingPublic
              ? t('home:actions.togglingPublic')
              : isPublic
                ? t('home:actions.makePrivate')
                : t('home:actions.makePublic')}
          </button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={onDelete}
        className={`btn-ghost-danger shrink-0 whitespace-nowrap ${btnPad}`}
      >
        {t('home:actions.delete')}
      </button>
    </div>
  )
}

function resolveOutcomeSpineColor(kind: MatchStatusBadge['kind']): string {
  if (kind === 'good') return '#35536B'
  if (kind === 'evil') return '#8E3B36'
  if (kind === 'no-players') return '#BFA98A'
  return '#9C7A3C'
}

function FeaturedLogSnippet({ latestLog }: { latestLog: string | null }) {
  const { t } = useLocale()
  return (
    <div className="border-l-2 border-[var(--brass)]/75 bg-[var(--bg-panel)]/70 py-2 pr-3 pl-3">
      <p className="text-[11px] font-medium text-[var(--brass)]">
        {t('home:card.latestLog')}
      </p>
      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--ink)]">
        {latestLog ?? t('home:card.noLog')}
      </p>
    </div>
  )
}

export const FeaturedMatchCard = memo(function FeaturedMatchCard({
  match,
  customAwards,
  motionOn,
  pageTransition,
  onDelete,
  isPublic = false,
  canTogglePublic = false,
  togglingPublic = false,
  onTogglePublic,
}: {
  match: MatchListItem
  customAwards: readonly CustomAwardDef[]
  motionOn: boolean
  pageTransition: PageTransitionHandler
  onDelete: () => void
  isPublic?: boolean
  canTogglePublic?: boolean
  togglingPublic?: boolean
  onTogglePublic?: () => void
}) {
  const { locale, t } = useLocale()
  const status = resolveMatchListStatusBadge(match, locale)
  const spineColor = resolveOutcomeSpineColor(status.kind)
  const phaseLabel = resolveCurrentPhaseLabel(match, locale)
  const latestLog = extractLatestLogPreview(match, 108, locale)
  const updatedText = new Date(match.updatedAt).toLocaleString(locale)
  const scriptDisplayName = resolveMatchListScriptName(match, locale)
  const scriptVersion = isMatchSummary(match)
    ? match.scriptVersion
    : resolveScriptVersion(match.script)
  const isSample = isMatchSummary(match) ? match.isSample : isSampleMatch(match)
  const playerCount = isMatchSummary(match)
    ? match.playerCount
    : match.players.length
  const eventCount = isMatchSummary(match)
    ? match.eventCount
    : match.events.length
  const hasEvents = isMatchSummary(match)
    ? match.hasEvents
    : match.events.length > 0
  const matchPath = `/matches/${match.id}`
  const preloadEditor = () => preloadRoute(matchPath)

  return (
    <motion.article
      data-testid="home-featured-match"
      initial={motionOn ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={
        motionOn
          ? { opacity: 0, y: -6, transition: motionExitTransition(true) }
          : { opacity: 0 }
      }
      transition={{
        opacity: motionTransition(motionOn, MOTION_DURATION.enter),
        y: motionTransition(motionOn, MOTION_DURATION.enter),
      }}
      className="folio-dossier-card group overflow-hidden py-5 pr-5 pl-6"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: spineColor }}
      />
      <div className="relative z-10 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-manuscript inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--brass)]">
              <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
              {t('home:card.featuredBadge')}
            </span>
            <span
              className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${status.className}`}
            >
              {status.label}
            </span>
            {isSample ? (
              <span
                data-testid="sample-match-badge"
                className="inline-flex items-center rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--brass)]"
              >
                {t('home:card.sampleBadge')}
              </span>
            ) : null}
            {isPublic ? (
              <span
                data-testid="home-match-public-badge"
                className="inline-flex items-center rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--crystal)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--crystal)]"
              >
                {t('home:card.publicBadge')}
              </span>
            ) : null}
          </div>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            {t('home:card.updatedAt', { time: updatedText })}
          </span>
        </div>

        <Link
          to={matchPath}
          onPointerEnter={preloadEditor}
          onFocus={preloadEditor}
          onClick={(e) => pageTransition(e, matchPath)}
          className="flex flex-col gap-2 touch-manipulation"
        >
          <h3 className="font-manuscript text-xl font-semibold tracking-tight text-balance text-[var(--ink)] transition-colors group-hover:text-[var(--accent)]">
            {match.title || scriptDisplayName}
          </h3>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums">
            <span className="font-medium text-[var(--ink)]">{scriptDisplayName}</span>
            {scriptVersion ? (
              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.2 text-[10px] font-medium text-[var(--ink-muted)]">
                {scriptVersion}
              </span>
            ) : null}
            <span aria-hidden="true" className="text-[var(--line-ornament)]">·</span>
            <span>{t('home:card.playersCount', { count: playerCount })}</span>
            <span aria-hidden="true" className="text-[var(--line-ornament)]">·</span>
            <span>{phaseLabel}</span>
            <span aria-hidden="true" className="text-[var(--line-ornament)]">·</span>
            <span>{t('home:card.eventsCount', { count: eventCount })}</span>
          </p>
        </Link>

        <FeaturedLogSnippet latestLog={latestLog} />
        <MatchRoleRow match={match} maxIcons={12} iconSize={28} />
        <MatchAwardBadges match={match} awards={customAwards} limit={3} />
        <MatchQuickActions
          matchId={match.id}
          hasEvents={hasEvents}
          pageTransition={pageTransition}
          onDelete={onDelete}
          featured
          isPublic={isPublic}
          canTogglePublic={canTogglePublic}
          togglingPublic={togglingPublic}
          onTogglePublic={onTogglePublic}
        />
      </div>
    </motion.article>
  )
})

export const CompactMatchCard = memo(function CompactMatchCard({
  match,
  customAwards,
  index,
  motionOn,
  pageTransition,
  onDelete,
  isPublic = false,
  canTogglePublic = false,
  togglingPublic = false,
  onTogglePublic,
}: {
  match: MatchListItem
  customAwards: readonly CustomAwardDef[]
  index: number
  motionOn: boolean
  pageTransition: PageTransitionHandler
  onDelete: () => void
  isPublic?: boolean
  canTogglePublic?: boolean
  togglingPublic?: boolean
  onTogglePublic?: () => void
}) {
  const { locale, t } = useLocale()
  const status = resolveMatchListStatusBadge(match, locale)
  const spineColor = resolveOutcomeSpineColor(status.kind)
  const phaseLabel = resolveCurrentPhaseLabel(match, locale)
  const scriptDisplayName = resolveMatchListScriptName(match, locale)
  const scriptVersion = isMatchSummary(match)
    ? match.scriptVersion
    : resolveScriptVersion(match.script)
  const isSample = isMatchSummary(match) ? match.isSample : isSampleMatch(match)
  const playerCount = isMatchSummary(match)
    ? match.playerCount
    : match.players.length
  const eventCount = isMatchSummary(match)
    ? match.eventCount
    : match.events.length
  const hasEvents = isMatchSummary(match)
    ? match.hasEvents
    : match.events.length > 0
  const matchPath = `/matches/${match.id}`
  const preloadEditor = () => preloadRoute(matchPath)
  const cappedDelay = staggerDelay(Math.min(index, 10))

  return (
    <motion.li
      data-testid="home-compact-match"
      initial={motionOn ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={
        motionOn
          ? { opacity: 0, y: -6, transition: motionExitTransition(true) }
          : { opacity: 0 }
      }
      transition={{
        opacity: motionTransition(motionOn, MOTION_DURATION.enter, cappedDelay),
        y: motionTransition(motionOn, MOTION_DURATION.enter, cappedDelay),
      }}
      className="folio-dossier-card group overflow-hidden py-4 pr-4 pl-5"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
        style={{ backgroundColor: spineColor }}
      />
      <div className="relative z-10 flex h-full flex-col justify-between gap-3.5">
        <Link
          to={matchPath}
          onPointerEnter={preloadEditor}
          onFocus={preloadEditor}
          onClick={(e) => pageTransition(e, matchPath)}
          className="flex flex-1 flex-col gap-2 touch-manipulation"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="heading-card min-w-0 flex-1 truncate text-balance transition-colors group-hover:text-[var(--accent)]">
              {match.title || scriptDisplayName}
            </h3>
            <div className="flex shrink-0 items-center gap-1">
              {isSample ? (
                <span
                  data-testid="sample-match-badge"
                  className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--brass)]"
                >
                  {t('home:card.sampleBadge')}
                </span>
              ) : null}
              {isPublic ? (
                <span
                  data-testid="home-match-public-badge"
                  className="rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--crystal)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]"
                >
                  {t('home:card.publicBadge')}
                </span>
              ) : null}
              <span
                className={`rounded-[2px] border px-1.5 py-0.5 text-[11px] font-medium ${status.className}`}
              >
                {status.label}
              </span>
            </div>
          </div>

          <p className="flex flex-wrap items-center gap-x-1 text-xs text-[var(--ink-muted)] tabular-nums">
            <span>{scriptDisplayName}</span>
            {scriptVersion ? (
              <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.2 text-[10px] text-[var(--ink-muted)]">
                {scriptVersion}
              </span>
            ) : null}
            <span>·</span>
            <span>{t('home:card.playersShort', { count: playerCount })}</span>
            <span>·</span>
            <span>{phaseLabel}</span>
            <span>·</span>
            <span>{t('home:card.eventsShort', { count: eventCount })}</span>
          </p>

          <MatchRoleRow match={match} maxIcons={7} iconSize={24} />
          <MatchAwardBadges match={match} awards={customAwards} limit={2} />

          <p className="mt-auto text-[11px] text-[var(--ink-muted)]/85 tabular-nums">
            {new Date(match.updatedAt).toLocaleString(locale)}
          </p>
        </Link>

        <MatchQuickActions
          matchId={match.id}
          hasEvents={hasEvents}
          pageTransition={pageTransition}
          onDelete={onDelete}
          isPublic={isPublic}
          canTogglePublic={canTogglePublic}
          togglingPublic={togglingPublic}
          onTogglePublic={onTogglePublic}
        />
      </div>
    </motion.li>
  )
})
