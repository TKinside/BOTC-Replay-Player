import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  formatPhaseLabel,
  readMatchDemonBluffs,
  type Match,
  type Phase,
} from '@/domain'
import { getCustomScriptService, getMatchService } from '@/application'
import type { UserGroupBadge as UserGroupBadgeData } from '@/lib/accountContent'
import type { CommunityMatchSource } from '@/lib/communityContent'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import { expandLogTextPlain, stripTextColorMarkup } from '@/lib/customTextCompose'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { maskPlayersForBlindReplay } from '@/lib/replayPlayback'
import { eventInvolvesPlayer } from '@/lib/replayPlayerFocus'
import {
  localizeRoleDef,
  localizeRoleName,
  localizeScriptName,
} from '@/lib/roleLocalization'
import { buildProfilePath } from '@/lib/socialContent'
import {
  getLogDisplayStyleConfig,
  getLongImageStyleConfig,
} from '../../lib/appSettings'
import { requestAuthModal } from '../../lib/authApi'
import { formatPhaseDraftingCode } from '../../lib/astrolabeArcs'
import { FACTION_COLOR } from '../../lib/factionColor'
import {
  MOTION_DURATION,
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { buildStatusPillItems } from '../../lib/statusBadgeStyle'
import { useAppSettings } from '../../hooks/useAppSettings'
import { useAuth } from '../../hooks/useAuth'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { EventLogText } from '../EventLogText'
import { MatchAwardsHonorRoll } from '../MatchAwardsHonorRoll'
import { ReplayPlaybackPanel } from '../ReplayPlaybackPanel'
import { RoleIcon } from '../RoleIcon'
import { SeatingCircle } from '../SeatingCircle'
import { MatchClaimsPanel } from '../community/MatchClaimsPanel'
import { MatchCommentsSection } from '../community/MatchCommentsSection'
import { UserAvatar } from './UserAvatar'
import { UserGroupBadge } from './UserGroupBadge'

export interface MatchReadOnlyStageAuthor {
  handle: string
  displayName: string
  avatarUrl?: string | null
  groupBadge?: UserGroupBadgeData | null
}

export interface MatchReadOnlyStageProps {
  match: Match
  matchClientId?: string
  titleOverride?: string
  author?: MatchReadOnlyStageAuthor | null
  communityMode?: 'match' | 'none'
  defaultBlind?: boolean
  blindMode?: boolean
  onBlindModeChange?: (blind: boolean) => void
  allowImport?: boolean
  viewCount?: number
  expiryLabel?: string | null
  backLabel?: string
  onBack?: () => void
  positionLabel?: string
  hasPrev?: boolean
  hasNext?: boolean
  navBusy?: boolean
  onPrev?: () => void
  onNext?: () => void
  pageTurnDirection?: 1 | -1
  spineColor?: string
  onNotice?: (message: string) => void
}

type ReaderTab = 'replay' | 'log' | 'claims' | 'comments'

const READER_PAGE_VARIANTS = {
  enter: (dir: 1 | -1) => ({
    x: dir * 24,
    rotateY: dir * 6,
    opacity: 0,
  }),
  center: {
    x: 0,
    rotateY: 0,
    opacity: 1,
  },
  exit: (dir: 1 | -1) => ({
    x: dir * -18,
    rotateY: dir * -5,
    opacity: 0,
    pointerEvents: 'none' as const,
    transition: { duration: 0.15, ease: MOTION_EASE_IN },
  }),
}

function phaseSpineColor(kind: Phase['kind']): string {
  if (kind === 'night') return '#35536B'
  if (kind === 'day') return '#9C7A3C'
  return '#8E3B36'
}

function makeLocalMatchCopy(source: Match): Match {
  const now = new Date().toISOString()
  const rand = Math.random().toString(36).slice(2, 8)
  return {
    ...source,
    id: `match_${Date.now()}_${rand}`,
    createdAt: now,
    updatedAt: now,
  }
}

function ReadOnlyAuthorChip({
  author,
}: {
  author: MatchReadOnlyStageAuthor
}) {
  const { t } = useLocale()
  return (
    <Link
      to={buildProfilePath(author.handle)}
      data-testid="share-author-link"
      className="inline-flex items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs transition-colors hover:border-[var(--brass)]"
    >
      <UserAvatar
        avatarUrl={author.avatarUrl ?? null}
        displayName={author.displayName}
        handle={author.handle}
        size="xs"
      />
      <span className="text-[var(--ink-muted)]">
        {t('common:share.authorPrefix')}
      </span>
      <span className="font-medium text-[var(--ink)]">{author.displayName}</span>
      <UserGroupBadge badge={author.groupBadge ?? null} />
      <span className="hidden font-mono text-[10px] text-[var(--ink-muted)] sm:inline">
        @{author.handle}
      </span>
    </Link>
  )
}

function ReadOnlyLogView({
  match,
  blindMode,
  onToggleBlind,
}: {
  match: Match
  blindMode: boolean
  onToggleBlind: () => void
}) {
  const { locale, t } = useLocale()
  const { settings } = useAppSettings()
  const displayStyle = useMemo(
    () => getLogDisplayStyleConfig(settings),
    [settings],
  )
  const timeline = useMemo(() => derivePlayerTimeline(match), [match])
  const fullStatusSync = useMemo(
    () => deriveLivePlayerStatuses(match, timeline),
    [match, timeline],
  )

  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPhaseFilterId, setSelectedPhaseFilterId] = useState<string>('')
  const [syncedPhaseId, setSyncedPhaseId] = useState<string | null>(null)
  const [focusedPlayerId, setFocusedPlayerId] = useState<string | undefined>()
  const [filterByFocusedPlayer, setFilterByFocusedPlayer] = useState(false)

  const handleToggleFocusPlayer = useCallback((playerId: string) => {
    setFocusedPlayerId((prev) => {
      if (prev === playerId) {
        setFilterByFocusedPlayer(false)
        return undefined
      }
      return playerId
    })
  }, [])

  const handleClearFocus = useCallback(() => {
    setFocusedPlayerId(undefined)
    setFilterByFocusedPlayer(false)
  }, [])

  const nonEmptyPhases = useMemo(
    () =>
      match.phases.filter((phase) =>
        match.events.some((ev) => ev.phaseId === phase.id),
      ),
    [match.phases, match.events],
  )

  const syncedPhase = useMemo(
    () =>
      syncedPhaseId
        ? (match.phases.find((p) => p.id === syncedPhaseId) ?? null)
        : null,
    [match.phases, syncedPhaseId],
  )

  const syncedPlayersRaw = useMemo(() => {
    if (!syncedPhase) return timeline.latestPlayers
    return timeline.playersAfterPhase.get(syncedPhase.id) ?? timeline.latestPlayers
  }, [syncedPhase, timeline])

  const syncedStatusSync = useMemo(() => {
    if (!syncedPhase) return fullStatusSync
    const phaseIdx = match.phases.findIndex((p) => p.id === syncedPhase.id)
    if (phaseIdx < 0 || phaseIdx === match.phases.length - 1) {
      return fullStatusSync
    }
    const prefixPhases = match.phases.slice(0, phaseIdx + 1)
    const allowedPhaseIds = new Set(prefixPhases.map((p) => p.id))
    const prefixEvents = match.events.filter((ev) =>
      allowedPhaseIds.has(ev.phaseId),
    )
    return deriveLivePlayerStatuses({
      ...match,
      phases: prefixPhases,
      events: prefixEvents,
    })
  }, [syncedPhase, match, fullStatusSync])

  const displayMatch = useMemo<Match>(() => {
    if (!blindMode) return match
    return {
      ...match,
      players: match.players.map((p) => ({
        ...p,
        roleId: undefined,
        cognitiveOverrideRoleId: undefined,
      })),
    }
  }, [match, blindMode])

  const syncedDisplayPlayers = useMemo(() => {
    if (!blindMode) return syncedPlayersRaw
    return maskPlayersForBlindReplay(syncedPlayersRaw)
  }, [syncedPlayersRaw, blindMode])

  const focusedPlayerData = useMemo(() => {
    if (!focusedPlayerId) return null
    const player = syncedDisplayPlayers.find((p) => p.id === focusedPlayerId)
    if (!player) return null
    const liveStatus = syncedStatusSync.byPlayerId.get(player.id)
    const statusPills = buildStatusPillItems(
      liveStatus,
      syncedStatusSync.customStatusColors,
      locale,
    )
    if (blindMode) {
      return {
        player,
        dead: Boolean(liveStatus?.dead),
        statusPills,
        mainRole: undefined,
        overrideRole: undefined,
      }
    }
    const rawPlayer =
      syncedPlayersRaw.find((p) => p.id === focusedPlayerId) ?? player
    const resolved = resolveSeatRoles(rawPlayer, match.script.roles, locale)
    return {
      player: rawPlayer,
      dead: Boolean(liveStatus?.dead),
      statusPills,
      mainRole: resolved.mainRole,
      overrideRole: resolved.overrideRole,
    }
  }, [
    focusedPlayerId,
    syncedDisplayPlayers,
    syncedPlayersRaw,
    syncedStatusSync,
    locale,
    blindMode,
    match.script.roles,
  ])

  const bluffRoles = useMemo(() => {
    if (blindMode) return []
    const bluffIds = readMatchDemonBluffs(match)
    if (bluffIds.length === 0) return []
    const byId = new Map(match.script.roles.map((r) => [r.id, r]))
    return bluffIds
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .map((r) => localizeRoleDef(r, locale))
  }, [blindMode, match, locale])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredPhaseBlocks = useMemo(() => {
    const blocks: Array<{
      phase: Phase
      label: string
      events: Array<{
        event: Match['events'][number]
        isFocusMatch: boolean
      }>
    }> = []

    for (const phase of match.phases) {
      if (selectedPhaseFilterId && phase.id !== selectedPhaseFilterId) continue
      const phaseEvents = match.events.filter((ev) => ev.phaseId === phase.id)
      if (phaseEvents.length === 0) continue

      const matchedEvents: Array<{
        event: Match['events'][number]
        isFocusMatch: boolean
      }> = []

      for (const ev of phaseEvents) {
        const beforePlayers =
          timeline.playersBeforeEvent.get(ev.id) ?? timeline.initialPlayers
        const isFocusMatch = focusedPlayerId
          ? eventInvolvesPlayer(ev, focusedPlayerId, beforePlayers)
          : false
        if (focusedPlayerId && filterByFocusedPlayer && !isFocusMatch) {
          continue
        }
        if (normalizedQuery) {
          const searchPlayers = blindMode
            ? maskPlayersForBlindReplay(beforePlayers)
            : beforePlayers
          const plain = stripTextColorMarkup(
            expandLogTextPlain(ev.text ?? '', {
              players: searchPlayers,
              roles: blindMode ? [] : match.script.roles,
            }),
          ).toLowerCase()
          const rawLower = (ev.text ?? '').toLowerCase()
          if (
            !plain.includes(normalizedQuery) &&
            (blindMode || !rawLower.includes(normalizedQuery))
          ) {
            continue
          }
        }
        matchedEvents.push({ event: ev, isFocusMatch })
      }

      if (matchedEvents.length > 0) {
        blocks.push({
          phase,
          label:
            phase.label || formatPhaseLabel(phase.kind, phase.index, locale),
          events: matchedEvents,
        })
      }
    }
    return blocks
  }, [
    match.phases,
    match.events,
    match.script.roles,
    selectedPhaseFilterId,
    timeline.playersBeforeEvent,
    timeline.initialPlayers,
    focusedPlayerId,
    filterByFocusedPlayer,
    normalizedQuery,
    blindMode,
    locale,
  ])

  const syncedPhaseLabel = syncedPhase
    ? syncedPhase.label ||
      formatPhaseLabel(syncedPhase.kind, syncedPhase.index, locale)
    : t('common:matchReader.syncPhaseLatest')

  return (
    <div className="space-y-3.5">
      {/* Top filter, search, and perspective bar */}
      <div className="flex flex-col gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1 sm:max-w-[240px]">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="readonly-log-search"
              placeholder={t('common:matchReader.logSearchPlaceholder')}
              aria-label={t('common:matchReader.logSearchPlaceholder')}
              className="min-h-8 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedPhaseFilterId('')}
              aria-pressed={selectedPhaseFilterId === ''}
              className={`min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors touch-manipulation ${
                selectedPhaseFilterId === ''
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {t('common:matchReader.allPhases')}
            </button>
            {nonEmptyPhases.map((phase) => {
              const active = selectedPhaseFilterId === phase.id
              const code = formatPhaseDraftingCode(phase.kind, phase.index)
              return (
                <button
                  key={phase.id}
                  type="button"
                  onClick={() =>
                    setSelectedPhaseFilterId((prev) =>
                      prev === phase.id ? '' : phase.id,
                    )
                  }
                  aria-pressed={active}
                  title={
                    phase.label ||
                    formatPhaseLabel(phase.kind, phase.index, locale)
                  }
                  className={`min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap tabular-nums transition-colors touch-manipulation ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {code}
                </button>
              )
            })}
          </div>

          {focusedPlayerData && filterByFocusedPlayer ? (
            <button
              type="button"
              onClick={() => setFilterByFocusedPlayer(false)}
              className="inline-flex min-h-7 items-center gap-1 rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--brass)]"
            >
              <span>
                {t('common:matchReader.focusedPlayerFilterOn', {
                  name: focusedPlayerData.player.name,
                })}
              </span>
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
        </div>

        <button
          type="button"
          data-testid="readonly-log-blind-toggle"
          onClick={onToggleBlind}
          className="btn-secondary min-h-8 shrink-0 px-3 text-xs whitespace-nowrap"
        >
          {blindMode
            ? t('common:share.blindToggleOff')
            : t('common:share.blindToggleOn')}
        </button>
      </div>

      {/* Two-column desktop reader: sticky left table + scrollable right log */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-3 lg:sticky lg:top-4">
          <div className="grimoire-sheet p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--line)]/75 pb-2 px-1">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--ink)]">
                  {t('common:matchReader.syncPhaseLabel', {
                    phase: syncedPhaseLabel,
                  })}
                </p>
                {!syncedPhase ? (
                  <p className="mt-0.5 text-[10px] text-[var(--ink-muted)]">
                    {t('common:matchReader.phaseSyncHint')}
                  </p>
                ) : null}
              </div>
              {syncedPhase ? (
                <button
                  type="button"
                  data-testid="readonly-phase-reset-btn"
                  onClick={() => setSyncedPhaseId(null)}
                  className="btn-ghost min-h-7 shrink-0 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] whitespace-nowrap"
                >
                  {t('common:matchReader.resetToLatest')}
                </button>
              ) : null}
            </div>

            <SeatingCircle
              match={displayMatch}
              effectivePlayers={syncedDisplayPlayers}
              statusSync={syncedStatusSync}
              selectedPlayerId={focusedPlayerId}
              onSelectPlayer={handleToggleFocusPlayer}
              phaseKind={syncedPhase?.kind}
              embedded
              compact
            />
          </div>

          {/* Player Focus Card */}
          <div
            data-testid="readonly-player-focus-card"
            className={`grimoire-sheet px-3 py-2.5 ${
              focusedPlayerData ? 'border-l-[3px] border-l-[var(--brass)]' : ''
            }`}
          >
            {focusedPlayerData ? (
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  {!blindMode && focusedPlayerData.mainRole ? (
                    <RoleIcon
                      role={focusedPlayerData.mainRole}
                      badgeRole={focusedPlayerData.overrideRole}
                      size={32}
                      className="mt-0.5 shrink-0"
                    />
                  ) : null}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.2 font-semibold text-[var(--ink-muted)] tabular-nums">
                        #{focusedPlayerData.player.seatIndex + 1}
                      </span>
                      <span className="font-semibold text-[var(--ink)]">
                        {focusedPlayerData.player.name}
                      </span>
                      {!blindMode && focusedPlayerData.mainRole ? (
                        <span
                          className="font-medium"
                          style={{
                            color:
                              FACTION_COLOR[focusedPlayerData.mainRole.faction],
                          }}
                        >
                          {localizeRoleName(focusedPlayerData.mainRole, locale)}
                        </span>
                      ) : null}
                      {!blindMode && focusedPlayerData.overrideRole ? (
                        <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-panel)] px-1.5 py-0.2 text-[10px] text-[var(--ink-muted)]">
                          {t('common:matchReader.cognitiveOverrideTag', {
                            role: localizeRoleName(
                              focusedPlayerData.overrideRole,
                              locale,
                            ),
                          })}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded-[2px] border px-1.5 py-0.2 text-[10px] font-medium ${
                          focusedPlayerData.dead
                            ? 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
                            : 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]'
                        }`}
                      >
                        {focusedPlayerData.dead
                          ? t('common:matchReader.deadLabel')
                          : t('common:matchReader.aliveLabel')}
                      </span>
                      {focusedPlayerData.statusPills.map((pill) => (
                        <span
                          key={pill.key}
                          style={pill.pillStyle}
                          className="rounded-[2px] border px-1.5 py-0.2 text-[10px] font-medium"
                        >
                          {pill.label}
                        </span>
                      ))}
                    </div>

                    {blindMode ? (
                      <p className="text-[11px] text-[var(--ink-muted)]">
                        {t('common:matchReader.blindFocusHidden')}
                      </p>
                    ) : (
                      <p className="line-clamp-3 text-[11px] leading-snug text-[var(--ink-muted)]">
                        {focusedPlayerData.mainRole?.ability ||
                          t('common:matchReader.noAbilityText')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]/70 pt-2">
                  <button
                    type="button"
                    data-testid="readonly-focus-filter-toggle"
                    aria-pressed={filterByFocusedPlayer}
                    onClick={() => setFilterByFocusedPlayer((v) => !v)}
                    className={`min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors touch-manipulation ${
                      filterByFocusedPlayer
                        ? 'border-[var(--brass)] bg-[var(--bg-panel)] text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:border-[var(--brass)]/70 hover:text-[var(--ink)]'
                    }`}
                  >
                    {t('common:matchReader.focusedPlayerFilterOn', {
                      name: focusedPlayerData.player.name,
                    })}
                  </button>
                  <button
                    type="button"
                    data-testid="readonly-focus-clear"
                    onClick={handleClearFocus}
                    className="btn-ghost min-h-7 px-2 py-0.5 text-[11px]"
                  >
                    {t('common:matchReader.clearFocus')}
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-center text-[11px] text-[var(--ink-muted)]">
                {t('common:matchReader.seatFocusHint')}
              </p>
            )}
          </div>

          {/* Readonly Demon Bluffs strip (omniscient only) */}
          {!blindMode && bluffRoles.length > 0 ? (
            <div
              data-testid="readonly-demon-bluffs"
              className="grimoire-sheet flex flex-wrap items-center gap-2 px-3 py-2 text-xs"
            >
              <span className="font-medium text-[var(--ink-muted)]">
                {t('editor:bluffs.readonlyLabel')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {bluffRoles.map((role) => (
                  <span
                    key={role.id}
                    className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5"
                  >
                    <RoleIcon role={role} size={18} />
                    <span
                      className="font-medium"
                      style={{ color: FACTION_COLOR[role.faction] }}
                    >
                      {role.name}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Right scrollable log & honor roll */}
        <div className="space-y-3">
          {filteredPhaseBlocks.length === 0 ? (
            <div className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/55 px-4 py-10 text-center text-xs text-[var(--ink-muted)]">
              {t('common:matchReader.filteredLogsEmpty')}
            </div>
          ) : (
            filteredPhaseBlocks.map(({ phase, label, events }) => {
              const isSynced = syncedPhaseId === phase.id
              return (
                <section
                  key={phase.id}
                  data-testid={`readonly-phase-card-${phase.id}`}
                  className={`relative overflow-hidden rounded-[2px] border bg-[var(--bg-panel)]/65 py-3 pr-3.5 pl-4 transition-colors ${
                    isSynced
                      ? 'border-[var(--brass)]'
                      : 'border-[var(--line)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                    style={{ backgroundColor: phaseSpineColor(phase.kind) }}
                  />
                  <button
                    type="button"
                    aria-pressed={isSynced}
                    data-testid={`readonly-phase-heading-${phase.id}`}
                    onClick={() =>
                      setSyncedPhaseId((prev) =>
                        prev === phase.id ? null : phase.id,
                      )
                    }
                    className={`mb-2 flex w-full items-center justify-between gap-2 border-b pb-1.5 text-left transition-colors touch-manipulation ${
                      isSynced
                        ? 'border-[var(--brass)]/75 text-[var(--accent)]'
                        : 'border-[var(--line)]/70 text-[var(--ink)] hover:text-[var(--accent)]'
                    }`}
                  >
                    <span className="font-manuscript text-xs font-semibold">
                      {label}
                    </span>
                    <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {formatPhaseDraftingCode(phase.kind, phase.index)}
                    </span>
                  </button>
                  <ol className="space-y-1.5 text-xs leading-relaxed text-[var(--ink)]">
                    {events.map(({ event: ev, isFocusMatch }) => {
                      const beforePlayers =
                        timeline.playersBeforeEvent.get(ev.id) ??
                        timeline.initialPlayers
                      const beforeStatuses =
                        fullStatusSync.statusBeforeEvent.get(ev.id) ??
                        fullStatusSync.byPlayerId
                      const highlightRow =
                        Boolean(focusedPlayerId) &&
                        !filterByFocusedPlayer &&
                        isFocusMatch
                      return (
                        <li
                          key={ev.id}
                          data-focus-matched={highlightRow ? 'true' : undefined}
                          className={`rounded-[2px] bg-[var(--bg-elevated)] px-2.5 py-1.5 ${
                            highlightRow
                              ? 'border-l-2 border-l-[var(--brass)]'
                              : ''
                          }`}
                        >
                          <EventLogText
                            text={ev.text ?? ''}
                            roles={match.script.roles}
                            players={beforePlayers}
                            playerStatuses={beforeStatuses}
                            customStatusColors={fullStatusSync.customStatusColors}
                            displayStyle={displayStyle}
                            maskPlayerRoles={blindMode}
                          />
                        </li>
                      )
                    })}
                  </ol>
                </section>
              )
            })
          )}

          <MatchAwardsHonorRoll
            match={displayMatch}
            testId="readonly-awards-honor-roll"
          />
        </div>
      </div>
    </div>
  )
}

export function MatchReadOnlyStage({
  match,
  matchClientId,
  titleOverride,
  author = null,
  communityMode,
  defaultBlind = false,
  blindMode: blindModeProp,
  onBlindModeChange,
  allowImport = true,
  viewCount,
  expiryLabel = null,
  backLabel,
  onBack,
  positionLabel,
  hasPrev = false,
  hasNext = false,
  navBusy = false,
  onPrev,
  onNext,
  pageTurnDirection = 1,
  spineColor,
  onNotice,
}: MatchReadOnlyStageProps) {
  const { locale, t } = useLocale()
  const auth = useAuth()
  const motionOn = useMotionEnabled()
  const { settings } = useAppSettings()
  const exportStyle = useMemo(
    () => getLongImageStyleConfig(settings),
    [settings],
  )

  const communitySource = useMemo<CommunityMatchSource | null>(() => {
    if (communityMode === 'none') return null
    const handle = author?.handle?.trim()
    const clientId = (matchClientId?.trim() || match.id).trim()
    if (!handle || !clientId) return null
    return {
      kind: 'match',
      handle,
      clientId,
    }
  }, [communityMode, author?.handle, matchClientId, match.id])

  const [activeTab, setActiveTab] = useState<ReaderTab>('replay')
  const effectiveTab: ReaderTab =
    !communitySource && (activeTab === 'claims' || activeTab === 'comments')
      ? 'replay'
      : activeTab
  const handleRequestAuth = useCallback(() => {
    requestAuthModal({ tab: 'login' })
  }, [])
  const [blindState, setBlindState] = useState<{
    matchId: string
    defaultBlind: boolean
    value: boolean
  }>(() => ({
    matchId: match.id,
    defaultBlind,
    value: defaultBlind,
  }))
  const effectiveBlindMode =
    blindModeProp !== undefined
      ? blindModeProp
      : blindState.matchId === match.id && blindState.defaultBlind === defaultBlind
        ? blindState.value
        : defaultBlind
  const handleToggleBlindMode = useCallback(() => {
    const next = !effectiveBlindMode
    if (blindModeProp === undefined) {
      setBlindState({ matchId: match.id, defaultBlind, value: next })
    }
    onBlindModeChange?.(next)
  }, [blindModeProp, defaultBlind, effectiveBlindMode, match.id, onBlindModeChange])
  const [exportingPng, setExportingPng] = useState(false)
  const [internalToast, setInternalToast] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const notify = useCallback(
    (msg: string) => {
      if (onNotice) {
        onNotice(msg)
        return
      }
      setInternalToast(msg)
      window.setTimeout(() => {
        setInternalToast((curr) => (curr === msg ? null : curr))
      }, 2600)
    },
    [onNotice],
  )

  const handleExportPng = async () => {
    if (exportingPng) return
    setExportingPng(true)
    setActionError(null)
    try {
      const blob = await getMatchService().exportLongImage(match, {
        style: exportStyle,
        locale,
      })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${localizeScriptName(match.script, locale)}-${match.id}.png`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '导出长图失败')
    } finally {
      setExportingPng(false)
    }
  }

  const handleImportMatchScript = async () => {
    setActionError(null)
    try {
      await getCustomScriptService().saveFromSnapshot(match.script)
      notify(t('common:share.importedToast'))
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '导入剧本失败')
    }
  }

  const handleSaveMatchCopy = async () => {
    setActionError(null)
    try {
      await getMatchService().save(makeLocalMatchCopy(match))
      notify(t('common:share.savedCopyToast'))
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '保存副本失败')
    }
  }

  const displayTitle =
    titleOverride || match.title || localizeScriptName(match.script, locale)
  const showNavBar = Boolean(onBack || onPrev || onNext)

  return (
    <div data-testid="match-readonly-stage" className="flex flex-col gap-4">
      {/* Optional compact navigation rail */}
      {showNavBar ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/80 pb-3">
          {onBack ? (
            <button
              type="button"
              data-testid="reader-back-btn"
              onClick={onBack}
              className="btn-secondary min-h-8 px-2.5 text-xs whitespace-nowrap"
            >
              ← {backLabel || t('common:matchReader.backToList')}
            </button>
          ) : (
            <span />
          )}

          {onPrev || onNext ? (
            <div className="flex items-center gap-1.5">
              {positionLabel ? (
                <span className="px-1.5 text-xs text-[var(--ink-muted)] tabular-nums">
                  {positionLabel}
                </span>
              ) : null}
              <button
                type="button"
                disabled={!hasPrev || navBusy}
                data-testid="reader-prev-btn"
                onClick={onPrev}
                className="btn-secondary min-h-8 px-2.5 text-xs whitespace-nowrap"
              >
                {t('common:matchReader.prevMatch')}
              </button>
              <button
                type="button"
                disabled={!hasNext || navBusy}
                data-testid="reader-next-btn"
                onClick={onNext}
                className="btn-secondary min-h-8 px-2.5 text-xs whitespace-nowrap"
              >
                {t('common:matchReader.nextMatch')}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="relative overflow-x-clip" style={{ perspective: 1400 }}>
        <AnimatePresence mode="popLayout" initial={false} custom={pageTurnDirection}>
          <motion.div
            key={match.id}
            custom={pageTurnDirection}
            variants={READER_PAGE_VARIANTS}
            initial={motionOn ? 'enter' : false}
            animate="center"
            exit={motionOn ? 'exit' : { opacity: 0, pointerEvents: 'none' }}
            transition={motionOn ? { duration: 0.24, ease: MOTION_EASE } : { duration: 0 }}
            style={{ transformOrigin: 'center center' }}
            className="flex flex-col gap-4"
          >
            {!onNotice && internalToast ? (
        <div
          role="status"
          className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
        >
          {internalToast}
        </div>
      ) : null}
      {actionError ? (
        <div
          role="alert"
          className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
        >
          {actionError}
        </div>
      ) : null}

      {/* Match Header */}
      <header
        style={spineColor ? { borderLeftColor: spineColor } : undefined}
        className={`flex flex-col gap-3 border-b border-[var(--line)] pb-4 lg:flex-row lg:items-center lg:justify-between ${
          spineColor ? 'border-l-[3px] pl-3.5' : ''
        }`}
      >
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              style={{ textWrap: 'balance' }}
              className="heading-page text-[var(--ink)]"
            >
              {displayTitle}
            </h2>
            {defaultBlind ? (
              <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                {t('common:share.blindBadge')}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--ink-muted)] tabular-nums">
            {author ? <ReadOnlyAuthorChip author={author} /> : null}
            <span>{localizeScriptName(match.script, locale)}</span>
            {typeof viewCount === 'number' ? (
              <span>· {t('common:share.viewsCount', { count: viewCount })}</span>
            ) : null}
            {expiryLabel ? <span>· {expiryLabel}</span> : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingPng}
            data-testid="share-export-png-btn"
            onClick={() => void handleExportPng()}
            className="btn-secondary min-h-9 px-3 text-xs whitespace-nowrap"
          >
            {exportingPng
              ? t('common:share.exportingPngBtn')
              : t('common:share.exportPngBtn')}
          </button>
          {allowImport ? (
            <>
              <button
                type="button"
                data-testid="share-import-script-btn"
                onClick={() => void handleImportMatchScript()}
                className="btn-secondary min-h-9 px-3 text-xs whitespace-nowrap"
              >
                {t('common:share.importScriptBtn')}
              </button>
              <button
                type="button"
                data-testid="share-save-match-btn"
                onClick={() => void handleSaveMatchCopy()}
                className="btn-primary min-h-9 px-3.5 text-xs whitespace-nowrap"
              >
                {t('common:share.saveCopyBtn')}
              </button>
            </>
          ) : null}
        </div>
      </header>

      {/* Segmented Replay / Text Log / Community Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <LayoutGroup id="readonly-match-tabs">
          <div
            role="tablist"
            className="inline-flex w-full flex-wrap items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-1 sm:w-auto sm:self-start"
          >
            {(
              [
                {
                  id: 'replay' as const,
                  testId: 'share-tab-replay',
                  label: t('common:share.tabReplay'),
                },
                {
                  id: 'log' as const,
                  testId: 'share-tab-log',
                  label: t('common:share.tabLog'),
                },
                ...(communitySource
                  ? [
                      {
                        id: 'claims' as const,
                        testId: 'readonly-tab-claims',
                        label: t('common:matchReader.tabClaims'),
                      },
                      {
                        id: 'comments' as const,
                        testId: 'readonly-tab-comments',
                        label: t('common:matchReader.tabComments'),
                      },
                    ]
                  : []),
              ] as const
            ).map((tab) => {
              const active = effectiveTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={tab.testId}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative flex-1 rounded-[2px] px-4 py-1.5 text-xs transition-colors sm:flex-initial ${
                    active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="readonly-match-tab-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 whitespace-nowrap">
                    {tab.label}
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        {effectiveTab === 'claims' || effectiveTab === 'comments' ? (
          <button
            type="button"
            data-testid="readonly-community-blind-toggle"
            aria-pressed={effectiveBlindMode}
            onClick={handleToggleBlindMode}
            className="btn-secondary min-h-8 shrink-0 px-3 text-xs whitespace-nowrap"
          >
            {effectiveBlindMode
              ? t('common:share.blindToggleOff')
              : t('common:share.blindToggleOn')}
          </button>
        ) : null}
      </div>

      {/* Tab Content (overflow-x-clip keeps lg:sticky working inside ReadOnlyLogView) */}
      <div className="relative min-h-[280px] overflow-x-clip">
        <AnimatePresence mode="popLayout" initial={false}>
          {effectiveTab === 'replay' ? (
            <motion.div
              key={`readonly-replay-${match.id}`}
              role="tabpanel"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: -4,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, 0.13),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              <ReplayPlaybackPanel
                key={match.id}
                match={match}
                exportStyle={exportStyle}
                initialPerspective={effectiveBlindMode ? 'blind' : 'omniscient'}
                onGoToLog={() => setActiveTab('log')}
              />
            </motion.div>
          ) : effectiveTab === 'log' ? (
            <motion.div
              key={`readonly-log-${match.id}`}
              role="tabpanel"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: -4,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, 0.13),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              <ReadOnlyLogView
                key={match.id}
                match={match}
                blindMode={effectiveBlindMode}
                onToggleBlind={handleToggleBlindMode}
              />
            </motion.div>
          ) : effectiveTab === 'claims' && communitySource ? (
            <motion.div
              key={`readonly-claims-${match.id}`}
              role="tabpanel"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: -4,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, 0.13),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              <MatchClaimsPanel
                source={communitySource}
                blindMode={effectiveBlindMode}
                isLoggedIn={Boolean(auth.user)}
                onRequestAuth={handleRequestAuth}
              />
            </motion.div>
          ) : effectiveTab === 'comments' && communitySource ? (
            <motion.div
              key={`readonly-comments-${match.id}`}
              role="tabpanel"
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: -4,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, 0.13),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              <MatchCommentsSection
                source={communitySource}
                blindMode={effectiveBlindMode}
                isLoggedIn={Boolean(auth.user)}
                onRequestAuth={handleRequestAuth}
              />
            </motion.div>
          ) : null}
            </AnimatePresence>
          </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
