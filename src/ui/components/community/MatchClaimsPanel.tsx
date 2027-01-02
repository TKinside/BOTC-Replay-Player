import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { FactionId } from '@/domain'
import {
  CLAIM_NOTE_MAX_LENGTH,
  formatSeatNumber,
  type ClaimMode,
  type CommunityClaimSeat,
  type CommunityMatchSource,
  type MatchClaimsResponse,
} from '@/lib/communityContent'
import { buildProfilePath, type StorytellerDirectoryItem } from '@/lib/socialContent'
import {
  actOnSeatClaim,
  assignSeatClaimByOwner,
  fetchMatchClaims,
  submitSeatClaim,
  updateMatchCommunitySettings,
} from '../../lib/communityApi'
import { FACTION_COLOR } from '../../lib/factionColor'
import { searchStorytellerProfiles } from '../../lib/socialApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { UserAvatar } from '../social/UserAvatar'
import { UserGroupBadge } from '../social/UserGroupBadge'

export interface MatchClaimsPanelProps {
  source: CommunityMatchSource
  blindMode?: boolean
  isLoggedIn: boolean
  onRequestAuth?: () => void
  onClaimsChanged?: () => void
}

const VALID_FACTIONS: ReadonlySet<string> = new Set<FactionId>([
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
])

function resolveRoleInk(faction: string | null | undefined): string {
  if (faction && VALID_FACTIONS.has(faction)) {
    return FACTION_COLOR[faction as FactionId]
  }
  return FACTION_COLOR.unknown
}

function getSourceKey(source: CommunityMatchSource): string {
  return source.kind === 'match'
    ? `match:${source.handle.trim().toLowerCase()}:${source.clientId.trim()}`
    : `share:${source.slug.trim()}:${source.passcode?.trim() ?? ''}`
}

function getMatchClientId(source: CommunityMatchSource): string | null {
  if (source.kind === 'match') return source.clientId.trim() || null
  return source.matchClientId?.trim() || null
}

/**
 * Match seat claiming panel supporting both public profile/plaza matches and share links.
 * Strictly masks role names whenever `blindMode` is enabled to prevent spoilers.
 */
export function MatchClaimsPanel({
  source,
  blindMode = false,
  isLoggedIn,
  onRequestAuth,
  onClaimsChanged,
}: MatchClaimsPanelProps) {
  const { locale, t } = useLocale()
  const sourceKey = getSourceKey(source)
  const matchClientId = getMatchClientId(source)

  const [data, setData] = useState<MatchClaimsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  // Inline claim composer for a single seat
  const [claimingSeatId, setClaimingSeatId] = useState<string | null>(null)
  const [claimNote, setClaimNote] = useState('')

  // Inline owner @handle assignment drawer for a single seat
  const [assigningSeatId, setAssigningSeatId] = useState<string | null>(null)
  const [assignQuery, setAssignQuery] = useState('')
  const [assignResults, setAssignResults] = useState<StorytellerDirectoryItem[]>([])
  const [assignSearching, setAssignSearching] = useState(false)

  // Confirmation dialogs
  const [confirmUnclaim, setConfirmUnclaim] = useState<{
    claimId: string
    seatLabel: string
  } | null>(null)
  const [confirmRevoke, setConfirmRevoke] = useState<{
    claimId: string
    handle: string
    seatLabel: string
  } | null>(null)

  const stableSource = useMemo<CommunityMatchSource>(
    () =>
      source.kind === 'match'
        ? { kind: 'match', handle: source.handle, clientId: source.clientId }
        : {
            kind: 'share',
            slug: source.slug,
            passcode: source.passcode,
            matchClientId: source.matchClientId,
          },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sourceKey],
  )

  const loadClaims = useCallback(
    async (signal?: AbortSignal) => {
      setError(null)
      setLoading(true)
      try {
        const res = await fetchMatchClaims(stableSource, signal)
        if (!signal?.aborted) {
          setData(res)
        }
      } catch (err: unknown) {
        if (!signal?.aborted) {
          setError(err instanceof Error ? err.message : t('common:community.claims.loadFailed'))
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [stableSource, t],
  )

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void loadClaims(controller.signal)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [loadClaims])

  // Debounced profile search when storyteller opens seat assignment input
  useEffect(() => {
    if (!assigningSeatId) return
    const clean = assignQuery.trim().replace(/^@+/, '')
    if (!clean) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setAssignSearching(true)
      void searchStorytellerProfiles(clean, 8, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) {
            setAssignResults(items)
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setAssignResults([])
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setAssignSearching(false)
          }
        })
    }, 220)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [assigningSeatId, assignQuery])

  const suggestedSet = useMemo(
    () => new Set(data?.suggestedSeatPlayerIds ?? []),
    [data?.suggestedSeatPlayerIds],
  )

  const handleModeChange = async (nextMode: ClaimMode) => {
    if (!matchClientId || !data || data.claimMode === nextMode) return
    setBusyId('mode')
    setError(null)
    setNotice(null)
    try {
      await updateMatchCommunitySettings(matchClientId, { claimMode: nextMode })
      setNotice(t('common:community.claims.modeUpdated'))
      await loadClaims()
      onClaimsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.claims.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleSubmitClaim = async (seat: CommunityClaimSeat) => {
    if (!isLoggedIn) {
      onRequestAuth?.()
      return
    }
    setBusyId(`claim:${seat.seatPlayerId}`)
    setError(null)
    setNotice(null)
    try {
      const res = await submitSeatClaim(stableSource, {
        seatPlayerId: seat.seatPlayerId,
        note: claimNote.trim() || undefined,
      })
      setClaimingSeatId(null)
      setClaimNote('')
      setNotice(
        res.autoApproved
          ? t('common:community.claims.claimApprovedInstant')
          : t('common:community.claims.claimSubmitted'),
      )
      await loadClaims()
      onClaimsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.claims.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleClaimAction = async (
    claimId: string,
    action: 'approve' | 'reject' | 'revoke' | 'withdraw' | 'unclaim',
  ) => {
    setBusyId(`act:${claimId}`)
    setError(null)
    setNotice(null)
    try {
      await actOnSeatClaim(claimId, action)
      setConfirmUnclaim(null)
      setConfirmRevoke(null)
      await loadClaims()
      onClaimsChanged?.()
    } catch (err: unknown) {
      setConfirmUnclaim(null)
      setConfirmRevoke(null)
      setError(err instanceof Error ? err.message : t('common:community.claims.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const handleAssignHandle = async (seatPlayerId: string, rawHandle: string) => {
    const cleanHandle = rawHandle.trim().replace(/^@+/, '').toLowerCase()
    if (!matchClientId || !cleanHandle) return
    setBusyId(`assign:${seatPlayerId}`)
    setError(null)
    setNotice(null)
    try {
      await assignSeatClaimByOwner(matchClientId, {
        seatPlayerId,
        handle: cleanHandle,
      })
      setAssigningSeatId(null)
      setAssignQuery('')
      setAssignResults([])
      await loadClaims()
      onClaimsChanged?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:community.claims.actionFailed'))
    } finally {
      setBusyId(null)
    }
  }

  const cleanAssignInput = assignQuery.trim().replace(/^@+/, '').toLowerCase()
  const exactHandleInResults = assignResults.some(
    (item) => item.handle.toLowerCase() === cleanAssignInput,
  )

  return (
    <section
      data-testid="match-claims-panel"
      aria-label={t('common:community.claims.title')}
      className="grimoire-card relative space-y-3.5 p-4 sm:p-5"
    >
      <TarotCornerBrackets className="z-10" />

      {/* Header */}
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-2.5 border-b border-[var(--line)] pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="heading-card text-[var(--ink)]">
              {t('common:community.claims.title')}
            </h3>
            {data ? (
              <span
                data-testid="match-claim-mode-badge"
                className="rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]"
              >
                {t(`common:community.claims.mode.${data.claimMode}` as const)}
              </span>
            ) : null}
            {blindMode ? (
              <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[#E8EEF2] px-2 py-0.5 text-[10px] text-[var(--crystal)]">
                {t('common:community.claims.blindHiddenRole')}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('common:community.claims.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data?.isOwner && matchClientId ? (
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <span className="hidden sm:inline">{t('common:community.claims.modeLabel')}</span>
              <select
                data-testid="match-claim-mode-select"
                value={data.claimMode}
                disabled={busyId === 'mode'}
                onChange={(e) => void handleModeChange(e.target.value as ClaimMode)}
                className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                <option value="approval">{t('common:community.claims.mode.approval')}</option>
                <option value="instant">{t('common:community.claims.mode.instant')}</option>
                <option value="closed">{t('common:community.claims.mode.closed')}</option>
              </select>
            </label>
          ) : null}
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadClaims()}
            className="btn-secondary min-h-8 px-2.5 text-xs"
          >
            {t('common:community.claims.refreshBtn')}
          </button>
        </div>
      </div>

      {/* Notices & errors */}
      {error ? (
        <p
          role="alert"
          className="relative z-10 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="relative z-10 rounded-[2px] border border-[var(--brass)]/45 bg-[#F5EDD8]/75 px-3 py-1.5 text-xs text-[var(--ink)]">
          {notice}
        </p>
      ) : null}

      {/* Guest banner */}
      {!isLoggedIn ? (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-panel)]/85 px-3 py-2 text-xs">
          <span className="text-[var(--ink-muted)]">
            {t('common:community.claims.guestHint')}
          </span>
          {onRequestAuth ? (
            <button
              type="button"
              data-testid="claims-guest-login-btn"
              onClick={onRequestAuth}
              className="btn-primary min-h-7 px-2.5 text-xs"
            >
              {t('common:community.claims.loginBtn')}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* My active claim banner */}
      {isLoggedIn && data?.myClaim ? (
        <div
          data-testid="my-claim-banner"
          className="relative z-10 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)]/45 bg-[#FBF6E8] px-3 py-2 text-xs"
        >
          <span className="text-[var(--ink)]">
            {data.myClaim.status === 'pending'
              ? t('common:community.claims.myPendingNotice', {
                  seat: `${formatSeatNumber(data.myClaim.seatIndex, locale)} ${data.myClaim.seatName}`.trim(),
                })
              : t('common:community.claims.myApprovedNotice', {
                  seat: `${formatSeatNumber(data.myClaim.seatIndex, locale)} ${data.myClaim.seatName}`.trim(),
                })}
          </span>
          {data.myClaim.status === 'pending' ? (
            <button
              type="button"
              data-testid="withdraw-my-claim-btn"
              disabled={busyId === `act:${data.myClaim.id}`}
              onClick={() => void handleClaimAction(data.myClaim!.id, 'withdraw')}
              className="btn-secondary min-h-7 px-2.5 text-[11px]"
            >
              {t('common:community.claims.withdrawBtn')}
            </button>
          ) : data.myClaim.status === 'approved' ? (
            <button
              type="button"
              data-testid="unclaim-my-seat-btn"
              disabled={busyId === `act:${data.myClaim.id}`}
              onClick={() =>
                setConfirmUnclaim({
                  claimId: data.myClaim!.id,
                  seatLabel: `${formatSeatNumber(data.myClaim!.seatIndex, locale)} ${data.myClaim!.seatName}`.trim(),
                })
              }
              className="btn-secondary min-h-7 px-2.5 text-[11px] text-[var(--danger)]"
            >
              {t('common:community.claims.unclaimBtn')}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Closed hint for non-owners */}
      {data && data.claimMode === 'closed' && !data.isOwner ? (
        <p className="relative z-10 text-xs text-[var(--ink-muted)]">
          {t('common:community.claims.closedHint')}
        </p>
      ) : null}

      {/* Owner pending review list */}
      {data?.isOwner && data.pendingClaims.length > 0 ? (
        <div
          data-testid="owner-pending-claims"
          className="relative z-10 space-y-2 rounded-[2px] border border-[var(--brass)]/50 bg-[#F5EDD8]/45 p-3"
        >
          <h4 className="text-xs font-semibold text-[var(--ink)]">
            {t('common:community.claims.pendingSectionTitle', {
              count: data.pendingClaims.length,
            })}
          </h4>
          <div className="space-y-2">
            {data.pendingClaims.map((req) => {
              const rowBusy = busyId === `act:${req.id}`
              return (
                <div
                  key={req.id}
                  data-testid={`pending-claim-row-${req.id}`}
                  className="flex flex-col gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <UserAvatar
                        avatarUrl={req.claimer.avatarUrl}
                        displayName={req.claimer.displayName}
                        handle={req.claimer.handle}
                        size="xs"
                      />
                      <Link
                        to={buildProfilePath(req.claimer.handle)}
                        className="font-medium text-[var(--ink)] hover:text-[var(--crystal)] hover:underline"
                      >
                        {req.claimer.displayName}
                      </Link>
                      <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                        @{req.claimer.handle}
                      </span>
                      <UserGroupBadge badge={req.claimer.groupBadge} />
                      <span className="text-[var(--ink-muted)]">→</span>
                      <span className="font-medium text-[var(--ink)]">
                        {formatSeatNumber(req.seatIndex, locale)} {req.seatName}
                      </span>
                      {!blindMode && req.roleName ? (
                        <span className="text-[11px] text-[var(--ink-muted)]">
                          ({req.roleName})
                        </span>
                      ) : null}
                    </div>
                    {req.note ? (
                      <p className="text-[11px] text-[var(--ink-muted)]">{req.note}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`approve-claim-${req.id}`}
                      disabled={rowBusy}
                      onClick={() => void handleClaimAction(req.id, 'approve')}
                      className="btn-primary min-h-7 px-2.5 text-[11px]"
                    >
                      {t('common:community.claims.approveBtn')}
                    </button>
                    <button
                      type="button"
                      data-testid={`reject-claim-${req.id}`}
                      disabled={rowBusy}
                      onClick={() => void handleClaimAction(req.id, 'reject')}
                      className="btn-secondary min-h-7 px-2.5 text-[11px] text-[var(--danger)]"
                    >
                      {t('common:community.claims.rejectBtn')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Seats grid */}
      {loading && !data ? (
        <div className="relative z-10 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-20 animate-pulse rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70"
            />
          ))}
        </div>
      ) : !data || data.seats.length === 0 ? (
        <p className="relative z-10 py-4 text-center text-xs text-[var(--ink-muted)]">
          {t('common:community.claims.emptySeats')}
        </p>
      ) : (
        <div
          data-testid="match-claims-seat-grid"
          className="relative z-10 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {data.seats.map((seat) => {
            const seatNum = formatSeatNumber(seat.seatIndex, locale)
            const approved = seat.approvedClaim
            const isSuggested = !approved && suggestedSet.has(seat.seatPlayerId)
            const isMyApproved = Boolean(
              approved &&
                data.myClaim?.status === 'approved' &&
                data.myClaim.seatPlayerId === seat.seatPlayerId,
            )
            const isMyPending = Boolean(
              !approved &&
                data.myClaim?.status === 'pending' &&
                data.myClaim.seatPlayerId === seat.seatPlayerId,
            )
            const canPlayerClaim =
              !approved &&
              data.claimMode !== 'closed' &&
              (!isLoggedIn || !data.myClaim)
            const isClaimingThis = claimingSeatId === seat.seatPlayerId
            const isAssigningThis = assigningSeatId === seat.seatPlayerId
            const seatLabel = `${seatNum} ${seat.seatName}`.trim()

            return (
              <div
                key={seat.seatPlayerId}
                data-testid={`claim-seat-card-${seat.seatPlayerId}`}
                data-suggested={isSuggested ? 'true' : undefined}
                className={`flex flex-col justify-between gap-2 rounded-[2px] border p-3 transition-colors ${
                  isSuggested
                    ? 'border-[var(--brass)] bg-[#FBF6E8] ring-1 ring-[var(--brass)]/35'
                    : isMyApproved
                      ? 'border-[var(--crystal)]/55 bg-[#EEF3F6]/65'
                      : 'border-[var(--line)] bg-[var(--bg-panel)]/75'
                }`}
              >
                {/* Top seat metadata */}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--ink)] tabular-nums">
                        {seatNum}
                      </span>
                      <span className="truncate text-xs font-medium text-[var(--ink)]">
                        {seat.seatName}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {isSuggested ? (
                        <span
                          data-testid={`suggested-badge-${seat.seatPlayerId}`}
                          className="rounded-[2px] border border-[var(--brass)]/65 bg-[#F5EDD8] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5C22]"
                        >
                          {t('common:community.claims.suggestedBadge')}
                        </span>
                      ) : null}
                      {isMyApproved ? (
                        <span className="rounded-[2px] border border-[var(--crystal)]/40 bg-[#E8EEF2] px-1.5 py-0.5 text-[10px] font-medium text-[var(--crystal)]">
                          {t('common:community.claims.mySeatBadge')}
                        </span>
                      ) : isMyPending ? (
                        <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[#F5EDD8] px-1.5 py-0.5 text-[10px] text-[#7A5C22]">
                          {t('common:community.claims.pendingBadge')}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Role text ONLY when not blindMode */}
                  {!blindMode && seat.roleName ? (
                    <p
                      data-testid={`claim-seat-role-${seat.seatPlayerId}`}
                      className="text-[11px] font-medium"
                      style={{ color: resolveRoleInk(seat.faction) }}
                    >
                      {seat.roleName}
                    </p>
                  ) : null}
                </div>

                {/* Claimed identity or actions */}
                {approved ? (
                  <div className="space-y-1.5 border-t border-[var(--line)]/65 pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to={buildProfilePath(approved.claimer.handle)}
                        className="flex min-w-0 items-center gap-1.5 text-xs hover:text-[var(--crystal)] hover:underline"
                      >
                        <UserAvatar
                          avatarUrl={approved.claimer.avatarUrl}
                          displayName={approved.claimer.displayName}
                          handle={approved.claimer.handle}
                          size="xs"
                        />
                        <span className="truncate font-medium text-[var(--ink)]">
                          {approved.claimer.displayName}
                        </span>
                        <UserGroupBadge badge={approved.claimer.groupBadge} />
                      </Link>
                      {approved.assignedByOwner ? (
                        <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {t('common:community.claims.assignedTag')}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-[var(--ink-muted)]">
                      <span className="truncate font-mono">@{approved.claimer.handle}</span>
                      <div className="flex items-center gap-1.5">
                        {isMyApproved ? (
                          <button
                            type="button"
                            disabled={busyId === `act:${approved.id}`}
                            onClick={() =>
                              setConfirmUnclaim({
                                claimId: approved.id,
                                seatLabel,
                              })
                            }
                            className="text-[11px] text-[var(--danger)] hover:underline"
                          >
                            {t('common:community.claims.unclaimBtn')}
                          </button>
                        ) : null}
                        {data.isOwner ? (
                          <button
                            type="button"
                            data-testid={`revoke-seat-${seat.seatPlayerId}`}
                            disabled={busyId === `act:${approved.id}`}
                            onClick={() =>
                              setConfirmRevoke({
                                claimId: approved.id,
                                handle: approved.claimer.handle,
                                seatLabel,
                              })
                            }
                            className="text-[11px] text-[var(--danger)] hover:underline"
                          >
                            {t('common:community.claims.revokeBtn')}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 border-t border-[var(--line)]/65 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] text-[var(--ink-muted)]">
                        {t('common:community.claims.unclaimedLabel')}
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {isMyPending && data.myClaim ? (
                          <button
                            type="button"
                            disabled={busyId === `act:${data.myClaim.id}`}
                            onClick={() => void handleClaimAction(data.myClaim!.id, 'withdraw')}
                            className="btn-secondary min-h-7 px-2 text-[11px]"
                          >
                            {t('common:community.claims.withdrawBtn')}
                          </button>
                        ) : canPlayerClaim && !isClaimingThis ? (
                          <button
                            type="button"
                            data-testid={`claim-seat-btn-${seat.seatPlayerId}`}
                            onClick={() => {
                              if (!isLoggedIn) {
                                onRequestAuth?.()
                                return
                              }
                              setAssigningSeatId(null)
                              setClaimingSeatId(seat.seatPlayerId)
                              setClaimNote('')
                            }}
                            className="btn-secondary min-h-7 px-2 text-[11px]"
                          >
                            {data.claimMode === 'instant'
                              ? t('common:community.claims.instantClaimBtn')
                              : t('common:community.claims.applyClaimBtn')}
                          </button>
                        ) : null}

                        {data.isOwner && matchClientId && !isAssigningThis ? (
                          <button
                            type="button"
                            data-testid={`assign-seat-btn-${seat.seatPlayerId}`}
                            onClick={() => {
                              setClaimingSeatId(null)
                              setAssigningSeatId(seat.seatPlayerId)
                              setAssignQuery('')
                              setAssignResults([])
                            }}
                            className="btn-ghost min-h-7 px-2 text-[11px] text-[var(--crystal)]"
                          >
                            {t('common:community.claims.assignBtn')}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {/* Inline player claim note form */}
                    {isClaimingThis ? (
                      <div className="space-y-1.5 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)] p-2">
                        <input
                          type="text"
                          data-testid={`claim-note-input-${seat.seatPlayerId}`}
                          value={claimNote}
                          maxLength={CLAIM_NOTE_MAX_LENGTH}
                          onChange={(e) => setClaimNote(e.target.value)}
                          placeholder={t('common:community.claims.notePlaceholder')}
                          className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setClaimingSeatId(null)
                              setClaimNote('')
                            }}
                            className="btn-ghost min-h-7 px-2 text-[11px]"
                          >
                            {t('common:community.claims.cancelBtn')}
                          </button>
                          <button
                            type="button"
                            data-testid={`claim-submit-btn-${seat.seatPlayerId}`}
                            disabled={busyId === `claim:${seat.seatPlayerId}`}
                            onClick={() => void handleSubmitClaim(seat)}
                            className="btn-primary min-h-7 px-2.5 text-[11px]"
                          >
                            {busyId === `claim:${seat.seatPlayerId}`
                              ? t('common:community.claims.submittingBtn')
                              : data.claimMode === 'instant'
                                ? t('common:community.claims.instantClaimBtn')
                                : t('common:community.claims.submitClaimBtn')}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {/* Inline owner @handle assignment search */}
                    {isAssigningThis ? (
                      <div className="space-y-1.5 rounded-[2px] border border-[var(--crystal)]/40 bg-[var(--bg-elevated)] p-2">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="search"
                            data-testid={`assign-search-input-${seat.seatPlayerId}`}
                            value={assignQuery}
                            onChange={(e) => {
                              const next = e.target.value
                              setAssignQuery(next)
                              if (!next.trim().replace(/^@+/, '')) {
                                setAssignResults([])
                                setAssignSearching(false)
                              }
                            }}
                            placeholder={t('common:community.claims.assignSearchPlaceholder')}
                            className="min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--crystal)]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setAssigningSeatId(null)
                              setAssignQuery('')
                              setAssignResults([])
                            }}
                            className="btn-ghost min-h-7 px-2 text-[11px]"
                          >
                            {t('common:community.claims.cancelBtn')}
                          </button>
                        </div>

                        {cleanAssignInput ? (
                          <div className="max-h-40 space-y-1 overflow-y-auto">
                            {assignResults.map((profile) => (
                              <div
                                key={profile.handle}
                                className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--line)]/70 bg-[var(--bg-panel)]/70 px-2 py-1"
                              >
                                <div className="flex min-w-0 items-center gap-1.5 text-xs">
                                  <UserAvatar
                                    avatarUrl={profile.avatarUrl}
                                    displayName={profile.displayName}
                                    handle={profile.handle}
                                    size="xs"
                                  />
                                  <span className="truncate font-medium text-[var(--ink)]">
                                    {profile.displayName}
                                  </span>
                                  <span className="truncate font-mono text-[10px] text-[var(--ink-muted)]">
                                    @{profile.handle}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={busyId === `assign:${seat.seatPlayerId}`}
                                  onClick={() =>
                                    void handleAssignHandle(seat.seatPlayerId, profile.handle)
                                  }
                                  className="btn-primary min-h-6 shrink-0 px-2 text-[10px]"
                                >
                                  {t('common:community.claims.assignConfirmBtn')}
                                </button>
                              </div>
                            ))}

                            {!assignSearching && !exactHandleInResults ? (
                              <div className="flex items-center justify-between gap-2 rounded-[2px] border border-dashed border-[var(--line-ornament)] px-2 py-1.5 text-[11px]">
                                <span className="truncate text-[var(--ink-muted)]">
                                  {assignResults.length === 0
                                    ? t('common:community.claims.assignEmpty')
                                    : `@${cleanAssignInput}`}
                                </span>
                                <button
                                  type="button"
                                  data-testid={`assign-direct-btn-${seat.seatPlayerId}`}
                                  disabled={busyId === `assign:${seat.seatPlayerId}`}
                                  onClick={() =>
                                    void handleAssignHandle(seat.seatPlayerId, cleanAssignInput)
                                  }
                                  className="btn-secondary min-h-6 shrink-0 px-2 text-[10px]"
                                >
                                  {t('common:community.claims.assignDirectBtn', {
                                    handle: cleanAssignInput,
                                  })}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <GrimoireConfirmDialog
        open={Boolean(confirmUnclaim)}
        dialogKey="community-unclaim-confirm"
        title={t('common:community.claims.unclaimConfirmTitle')}
        description={t('common:community.claims.unclaimConfirmDesc', {
          seat: confirmUnclaim?.seatLabel ?? '',
        })}
        tone="danger"
        busy={Boolean(confirmUnclaim && busyId === `act:${confirmUnclaim.claimId}`)}
        onCancel={() => setConfirmUnclaim(null)}
        onConfirm={() => {
          if (confirmUnclaim) {
            void handleClaimAction(confirmUnclaim.claimId, 'unclaim')
          }
        }}
      />

      <GrimoireConfirmDialog
        open={Boolean(confirmRevoke)}
        dialogKey="community-revoke-claim-confirm"
        title={t('common:community.claims.revokeConfirmTitle')}
        description={t('common:community.claims.revokeConfirmDesc', {
          handle: confirmRevoke?.handle ?? '',
          seat: confirmRevoke?.seatLabel ?? '',
        })}
        tone="danger"
        busy={Boolean(confirmRevoke && busyId === `act:${confirmRevoke.claimId}`)}
        onCancel={() => setConfirmRevoke(null)}
        onConfirm={() => {
          if (confirmRevoke) {
            void handleClaimAction(confirmRevoke.claimId, 'revoke')
          }
        }}
      />
    </section>
  )
}
