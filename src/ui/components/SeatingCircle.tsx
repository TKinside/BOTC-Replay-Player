import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, LayoutGroup, animate, motion, useMotionValue, useTransform } from 'motion/react'
import {
  type ManualPlayerStatusOverrides,
  type Match,
  type PhaseKind,
  type Player,
  type RoleDef,
  type StatusSourceAttribution,
} from '@/domain'
import {
  findClosestSwapTargetSeat,
  SEAT_DRAG_THRESHOLD_PX,
  type SeatClientRect,
} from '../lib/seatingSeatDrag'
import {
  customAlignmentName,
  defaultAlignmentForFaction,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import type { TableNightOrderResult } from '@/lib/nightOrder'
import {
  addPlayerCustomStatusOverride,
  deriveLivePlayerStatuses,
  isRealGrimoireDead,
  isTownSquareDead,
  localizeCustomStatusLabel,
  NO_ABILITY_STATUS_KEY,
  NO_ABILITY_STATUS_LABEL,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  resolvePlayerDeathState,
  setPlayerDeathStateOverride,
  togglePlayerStatusOverride,
  type ManualStatusSourceInput,
  type PlayerDeathState,
  type PlayerLiveStatus,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import {
  localizeRoleName,
  localizeScriptLogoUrl,
  localizeScriptName,
} from '@/lib/roleLocalization'
import {
  SPECIAL_DEATH_STATE_COLORS,
  type StatusColorSpec,
} from '@/lib/statusColors'
import tableCenterDiscUrl from '@/assets/images/table-center-disc.webp'
import { toParchmentMentionInk } from '../lib/factionColor'
import { useAmbientRuntime } from '../hooks/useAmbientRuntime'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled, useMotionLevel } from '../hooks/useMotionLevel'
import { MOTION_EASE, MOTION_EASE_IN, MOTION_SPRINGS, motionSpring } from '../lib/motionPrefs'
import { NARRATIVE_SPRING } from '../lib/narrativeMotion'
import type {
  NightGuidedProgress,
  NightGuidedSlotState,
} from '../lib/nightGuidedFlow'
import {
  ASTROLABE_ARC_HEX,
  buildAstrolabeArcGeometries,
  type AstrolabeArcGeometry,
  type AstrolabeArcTone,
  type SeatingNarrativeArcs,
} from '../lib/astrolabeArcs'
import {
  computeSeatingCircleGeometry,
  type SeatingCircleSizeMode,
} from '../lib/seatingCircleLayout'
import {
  buildStatusPillItems,
  getBuiltinConditionToggles,
  type StatusPillItem,
} from '../lib/statusBadgeStyle'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { NightOrderBadge } from './NightOrderBadge'
import { RoleIcon } from './RoleIcon'
import { ShroudBadge } from './ShroudBadge'
import { CrystalMistOverlay } from './motion/CrystalMistOverlay'
import { ShroudDropOverlay } from './motion/ShroudDropOverlay'

interface SeatingCircleProps {
  match: Match
  /** Optional pre-computed timeline players (realtime or initial). */
  effectivePlayers?: readonly EffectivePlayer[]
  /** Pass null to suppress live shrouds/statuses (e.g. 开局 mode); omit to compute internally. */
  statusSync?: PlayerStatusSyncResult | null
  selectedPlayerId?: string
  onSelectPlayer: (playerId: string) => void
  /** Slightly denser layout for embedding inside compact mobile containers. */
  compact?: boolean
  /** Omit outer grimoire card & corner brackets when hosted inside another card. */
  embedded?: boolean
  /** Focused night mode for contextual night-order badges on circular seats. */
  nightFocus?: 'all' | 'first' | 'other'
  /** Optional active phase kind for subtle Day / Night tabletop lighting. */
  phaseKind?: PhaseKind
  /** Pre-computed table night-order ranks. */
  nightOrder?: TableNightOrderResult
  /** Pre-computed slot states (including exhausted & gained badges) for the active nightFocus. */
  nightSlotsByPlayerId?: ReadonlyMap<string, readonly NightGuidedSlotState[]>
  /** Night guided progression to mark logged actors and glide highlight the next actor. */
  nightProgress?: NightGuidedProgress | null
  /** Shared layoutId for the next night actor card ring. */
  nextHighlightLayoutId?: string
  /** Currently open seat status-manager target player ID. */
  managingPlayerId?: string | null
  /** Dual-trigger callback (right-click & hover mini button) to toggle status manager. */
  onToggleManagePlayer?: (playerId: string) => void
  /** Optional status override updater; enables built-in seat status quick menu when `onToggleManagePlayer` is not externally controlled. */
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  /** Optional callback to jump to and highlight a source log event in the Event Log tab. */
  onJumpToEvent?: (eventId: string) => void
  /** Optional 1px astrolabe action arcs & involved seats highlighted from log timeline. */
  narrativeArcs?: SeatingNarrativeArcs | null
  /** Optional top copperplate phase banner rendered during Replay phase transitions. */
  replayPhaseBanner?: {
    key: string
    code: string
    label: string
    kind: PhaseKind
  } | null
  /** Optional animation duration multiplier (1 at 1x, smaller at 2x–4x) used only by Replay. */
  replayMotionScale?: number
  /** Smoothly dims the center script logo/disc to a low-opacity watermark during replay steps. */
  dimCenterpiece?: boolean
  /** Optional replay overlay slot mounted inside the table inner ring above seats (z-25). */
  centerOverlay?: ReactNode
  /** Enlarges the full-size round table max width (used in Pure-Table Focus mode). */
  expanded?: boolean
  /** Enables direct pointer drag-and-swap between two seats (Round Table tab only). */
  onSwapSeats?: (playerIdA: string, playerIdB: string) => void
}

export const SeatingCircle = memo(function SeatingCircle({
  match,
  effectivePlayers,
  statusSync: statusSyncProp,
  selectedPlayerId,
  onSelectPlayer,
  compact = false,
  embedded = false,
  nightFocus = 'all',
  phaseKind,
  nightOrder,
  nightSlotsByPlayerId,
  nightProgress,
  nextHighlightLayoutId,
  managingPlayerId = null,
  onToggleManagePlayer,
  onUpdateStatusOverrides,
  onJumpToEvent,
  narrativeArcs = null,
  replayPhaseBanner = null,
  replayMotionScale = 1,
  dimCenterpiece = false,
  centerOverlay,
  expanded = false,
  onSwapSeats,
}: SeatingCircleProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const players = useMemo(() => {
    const source = effectivePlayers ?? match.players
    return source.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  }, [effectivePlayers, match.players])

  const n = Math.max(players.length, 1)
  const sizeMode: SeatingCircleSizeMode = compact
    ? 'compact'
    : embedded
      ? 'embedded'
      : 'full'
  const geometry = useMemo(
    () => computeSeatingCircleGeometry(players.length, sizeMode),
    [players.length, sizeMode],
  )

  const internalStatusSync = useMemo(
    () =>
      statusSyncProp === undefined ? deriveLivePlayerStatuses(match) : null,
    [match, statusSyncProp],
  )
  const activeStatusSync =
    statusSyncProp === undefined ? internalStatusSync : statusSyncProp
  const statusByPlayer = activeStatusSync?.byPlayerId

  const [internalManagingPlayerId, setInternalManagingPlayerId] = useState<
    string | null
  >(null)
  const useInternalManager =
    !onToggleManagePlayer &&
    Boolean(activeStatusSync && (onUpdateStatusOverrides || onJumpToEvent))
  const effectiveManagingPlayerId = useInternalManager
    ? internalManagingPlayerId
    : managingPlayerId
  const effectiveToggleManage = useInternalManager
    ? (pid: string) =>
        setInternalManagingPlayerId((cur) => (cur === pid ? null : pid))
    : onToggleManagePlayer

  const playersById = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players],
  )
  const rolesById = useMemo(
    () => new Map(match.script.roles.map((r) => [r.id, r])),
    [match.script.roles],
  )
  const townSquareAliveCount = useMemo(() => {
    if (!activeStatusSync || players.length === 0) return undefined
    return players.filter(
      (p) => !isTownSquareDead(statusByPlayer?.get(p.id)),
    ).length
  }, [activeStatusSync, players, statusByPlayer])
  const majorityThreshold =
    townSquareAliveCount !== undefined && townSquareAliveCount > 0
      ? Math.ceil(townSquareAliveCount / 2)
      : undefined
  const managingPlayer = useMemo(
    () =>
      useInternalManager && effectiveManagingPlayerId
        ? players.find((p) => p.id === effectiveManagingPlayerId) ?? null
        : null,
    [useInternalManager, effectiveManagingPlayerId, players],
  )

  const nextActorSlotKey =
    nightFocus !== 'all' && nightProgress?.nightKind === nightFocus
      ? nightProgress.nextActor?.slotKey
      : undefined
  const nextActorId =
    nightFocus !== 'all' && nightProgress?.nightKind === nightFocus
      ? nightProgress.nextActor?.player.id
      : undefined
  const progressSlotsByPlayerId = useMemo(() => {
    if (nightFocus === 'all' || nightProgress?.nightKind !== nightFocus) {
      return null
    }
    return nightProgress.allSlotsByPlayerId
  }, [nightFocus, nightProgress])

  const [logoFailedUrl, setLogoFailedUrl] = useState<string | null>(null)
  const selectionScopeId = useId()
  const selectionLayoutId =
    !embedded && !compact
      ? `seating-select-frame-${selectionScopeId}`
      : undefined
  const tableAreaRef = useRef<HTMLDivElement | null>(null)
  const onSwapSeatsRef = useRef(onSwapSeats)
  useEffect(() => {
    onSwapSeatsRef.current = onSwapSeats
  }, [onSwapSeats])
  const suppressClickUntilRef = useRef(0)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
    }
  }, [])

  const [dragVisual, setDragVisual] = useState<{
    draggingPlayerId: string
    targetPlayerId: string | null
    pointerX: number
    pointerY: number
  } | null>(null)

  const canDragSwap = Boolean(onSwapSeats) && players.length >= 2

  function handleSeatPointerDown(
    event: ReactPointerEvent<HTMLButtonElement>,
    playerId: string,
  ) {
    if (!canDragSwap || event.button > 0) return
    const container = tableAreaRef.current
    if (!container) return

    dragCleanupRef.current?.()

    const pointerId = event.pointerId
    const startX = event.clientX
    const startY = event.clientY
    const rects: SeatClientRect[] = []
    container
      .querySelectorAll<HTMLElement>('[data-seat-player-id]')
      .forEach((el) => {
        const pid = el.dataset.seatPlayerId
        if (!pid) return
        const box = el.getBoundingClientRect()
        rects.push({
          playerId: pid,
          left: box.left,
          top: box.top,
          right: box.right,
          bottom: box.bottom,
          centerX: (box.left + box.right) / 2,
          centerY: (box.top + box.bottom) / 2,
        })
      })

    let activeDrag = false
    let latestTargetId: string | null = null

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('blur', onWindowBlur)
      window.removeEventListener('keydown', onKeyDown)
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null
      }
      setDragVisual(null)
    }

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (!activeDrag) {
        if (dx * dx + dy * dy < SEAT_DRAG_THRESHOLD_PX * SEAT_DRAG_THRESHOLD_PX) {
          return
        }
        activeDrag = true
      }
      latestTargetId = findClosestSwapTargetSeat(
        moveEvent.clientX,
        moveEvent.clientY,
        rects,
        playerId,
      )
      setDragVisual({
        draggingPlayerId: playerId,
        targetPlayerId: latestTargetId,
        pointerX: moveEvent.clientX,
        pointerY: moveEvent.clientY,
      })
    }

    const onPointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return
      const wasActive = activeDrag
      const targetId = latestTargetId
      cleanup()
      if (wasActive) {
        suppressClickUntilRef.current = performance.now() + 260
        if (targetId && targetId !== playerId) {
          onSwapSeatsRef.current?.(playerId, targetId)
        }
      }
    }

    const onPointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return
      cleanup()
    }

    const onWindowBlur = () => {
      cleanup()
    }

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape') {
        cleanup()
      }
    }

    dragCleanupRef.current = cleanup
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('keydown', onKeyDown)
  }

  const draggingSeatMeta = useMemo(() => {
    if (!dragVisual) return null
    const player = players.find((p) => p.id === dragVisual.draggingPlayerId)
    if (!player) return null
    const resolved = resolveSeatRoles(player, match.script.roles, locale)
    return { player, ...resolved }
  }, [dragVisual, players, match.script.roles, locale])

  const scriptLogoUrl = localizeScriptLogoUrl(match.script, locale)
  const showLogoImage = Boolean(
    scriptLogoUrl && logoFailedUrl !== scriptLogoUrl,
  )
  const effectivePhaseKind: PhaseKind | undefined =
    phaseKind ??
    (nightFocus === 'first' || nightFocus === 'other' ? 'night' : undefined)

  const outerClass = compact && !embedded
    ? 'relative mx-auto w-full max-w-[24rem]'
    : embedded
      ? 'relative mx-auto w-full px-2.5 py-2.5'
      : 'grimoire-card relative overflow-hidden p-3 sm:p-3.5'

  return (
    <div className={outerClass}>
      <TableAtmosphereBackdrop phaseKind={effectivePhaseKind} />
      {!compact && !embedded && <TarotCornerBrackets ornate />}

      <div
        ref={tableAreaRef}
        className={`relative z-10 mx-auto aspect-square w-full touch-manipulation ${
          compact
            ? 'max-w-[23rem]'
            : embedded
              ? 'max-w-[33rem]'
              : expanded
                ? 'max-w-[33.5rem] 2xl:max-w-[40rem]'
                : 'max-w-[32.5rem] 2xl:max-w-[37.5rem]'
        }`}
        style={{ minHeight: geometry.minHeight }}
      >
        <AstrolabeBackdrop />
        <TableAtmosphereIndicator phaseKind={effectivePhaseKind} />

        <motion.div
          aria-hidden={dimCenterpiece || undefined}
          initial={false}
          animate={{ opacity: dimCenterpiece ? 0.14 : 1 }}
          transition={{ duration: motionOn ? 0.24 : 0, ease: MOTION_EASE }}
          className={`pointer-events-none absolute inset-0 ${
            dimCenterpiece ? '[&_*]:!pointer-events-none' : ''
          }`}
        >
          <RoundTableCenterpiece
            scriptName={localizeScriptName(match.script, locale)}
            playerCount={players.length}
            townSquareAliveCount={townSquareAliveCount}
            majorityThreshold={majorityThreshold}
            logoUrl={showLogoImage ? scriptLogoUrl : undefined}
            onLogoError={() => {
              if (scriptLogoUrl) setLogoFailedUrl(scriptLogoUrl)
            }}
            compact={compact || embedded}
            centerSizeClass={geometry.centerSizeClass}
          />
        </motion.div>

        <AstrolabeArcOverlay
          players={players}
          radiusPct={geometry.radius}
          narrativeArcs={narrativeArcs}
          motionScale={replayMotionScale}
        />

        <LayoutGroup id={`seating-select-${selectionScopeId}`}>
          {players.map((player, i) => {
            const angle = (Math.PI * 2 * i) / n - Math.PI / 2
            const x = 50 + geometry.radius * Math.cos(angle)
            const y = 50 + geometry.radius * Math.sin(angle)
            const { mainRole, overrideRole, trueRole, seatRoleLabel } =
              resolveSeatRoles(player, match.script.roles, locale)
            const fallbackSlots =
              nightFocus === 'first'
                ? nightOrder?.byPlayerId.get(player.id)?.firstNightSlots
                : nightFocus === 'other'
                  ? nightOrder?.byPlayerId.get(player.id)?.otherNightSlots
                  : undefined
            const slotStates =
              nightFocus === 'all'
                ? undefined
                : (nightSlotsByPlayerId?.get(player.id) ??
                  progressSlotsByPlayerId?.get(player.id))
            const badgeItems: SeatNightBadgeItem[] =
              slotStates && slotStates.length > 0
                ? slotStates.map((s) => ({
                    key: s.slotKey,
                    rank: s.rank,
                    source: s.source,
                    roleLabel: localizeRoleName(s.role, locale),
                    logged: s.logged,
                    exhausted: s.exhausted,
                    isNext: Boolean(
                      (nextActorSlotKey && s.slotKey === nextActorSlotKey) ||
                        s.isNext,
                    ),
                  }))
                : (fallbackSlots ?? []).map((s) => ({
                    key: s.slotKey,
                    rank: s.rank,
                    source: s.source,
                    roleLabel: localizeRoleName(s.role, locale),
                    logged: false,
                    exhausted: false,
                    isNext: false,
                  }))
            const hasActiveSlot = badgeItems.some((b) => !b.exhausted)
            const actsInFocusedNight =
              nightFocus === 'all' || hasActiveSlot
            const allActiveLogged =
              hasActiveSlot &&
              badgeItems.filter((b) => !b.exhausted).every((b) => b.logged)
            const arcHighlightTone =
              narrativeArcs && narrativeArcs.involvedPlayerIds.has(player.id)
                ? narrativeArcs.arcs.find(
                    (a) =>
                      a.fromPlayerId === player.id ||
                      a.toPlayerId === player.id,
                  )?.tone ?? narrativeArcs.activeTone
                : null

            return (
              <SeatToken
                key={player.id}
                player={player}
                role={mainRole}
                overrideRole={overrideRole}
                trueRole={trueRole}
                roleLabel={seatRoleLabel}
                liveStatus={statusByPlayer?.get(player.id)}
                customStatusColors={activeStatusSync?.customStatusColors}
                playersById={playersById}
                rolesById={rolesById}
                selected={player.id === selectedPlayerId}
                managing={effectiveManagingPlayerId === player.id}
                showSeat={match.settings.showSeatNumbers}
                tokenWidth={geometry.tokenWidth}
                iconSize={geometry.iconSize}
                compactText={geometry.compactText}
                badgeSize={geometry.badgeSize}
                nightFocus={nightFocus}
                nightBadges={badgeItems}
                dimmedByNightFilter={nightFocus !== 'all' && !actsInFocusedNight}
                isNextNightActor={Boolean(nextActorId && player.id === nextActorId)}
                isLoggedNightActor={allActiveLogged}
                arcHighlightTone={arcHighlightTone}
                nextHighlightLayoutId={nextHighlightLayoutId}
                selectionLayoutId={selectionLayoutId}
                enableSeatLayout={!embedded && !compact}
                layoutDep={`${player.seatIndex}:${players.length}:${sizeMode}`}
                style={{ left: `${x}%`, top: `${y}%` }}
                draggable={canDragSwap}
                isDraggingSource={dragVisual?.draggingPlayerId === player.id}
                isDragSwapTarget={dragVisual?.targetPlayerId === player.id}
                onPointerDown={
                  canDragSwap
                    ? (e) => handleSeatPointerDown(e, player.id)
                    : undefined
                }
                onClick={() => {
                  if (performance.now() < suppressClickUntilRef.current) return
                  onSelectPlayer(player.id)
                }}
                onToggleManage={
                  effectiveToggleManage
                    ? () => effectiveToggleManage(player.id)
                    : undefined
                }
              />
            )
          })}
        </LayoutGroup>

        {players.length === 0 && (
          <p className="font-manuscript absolute inset-x-0 bottom-5 text-center text-xs text-[var(--ink-muted)]">
            {t('editor:circle.emptyHint')}
          </p>
        )}

        {centerOverlay ? (
          <div className="pointer-events-none absolute inset-0 z-[25]">
            {centerOverlay}
          </div>
        ) : null}

        <ReplayStagePhaseRuler
          banner={replayPhaseBanner}
          motionScale={replayMotionScale}
        />
      </div>

      {managingPlayer && activeStatusSync ? (
        <SeatStatusQuickManager
          match={match}
          players={players}
          playersById={playersById}
          rolesById={rolesById}
          player={managingPlayer}
          liveStatus={statusByPlayer?.get(managingPlayer.id)}
          statusSync={activeStatusSync}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          onJumpToEvent={onJumpToEvent}
          onClose={() => setInternalManagingPlayerId(null)}
        />
      ) : null}

      {dragVisual && draggingSeatMeta && typeof document !== 'undefined'
        ? createPortal(
            <div
              aria-hidden="true"
              data-testid="seat-drag-ghost"
              className="pointer-events-none fixed top-0 left-0 z-[95] flex flex-col items-center gap-0.5 rounded border border-[var(--brass)] bg-[var(--bg-elevated)]/95 px-2 py-1.5 shadow-lg"
              style={{
                width: geometry.tokenWidth,
                transform: `translate3d(${dragVisual.pointerX}px, ${dragVisual.pointerY}px, 0) translate(-50%, -50%)`,
              }}
            >
              <RoleIcon
                role={draggingSeatMeta.mainRole}
                badgeRole={draggingSeatMeta.overrideRole}
                size={geometry.iconSize}
                seatLabel={
                  match.settings.showSeatNumbers
                    ? draggingSeatMeta.player.seatIndex + 1
                    : undefined
                }
              />
              <span className="w-full truncate text-center text-[11px] font-semibold text-[var(--ink)]">
                {draggingSeatMeta.player.name}
              </span>
              <span className="w-full truncate text-center text-[10px] text-[var(--ink-muted)]">
                {draggingSeatMeta.seatRoleLabel}
              </span>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
})

const AZIMUTH_CALIBRATION_TICKS = Array.from({ length: 48 }, (_, i) => {
  const angleRad = ((i * 7.5 - 90) * Math.PI) / 180
  const isCardinal = i % 12 === 0
  const isMajor = i % 4 === 0
  const rInner = isCardinal ? 366 : isMajor ? 369 : 373
  const rOuter = isCardinal ? 384 : 382
  return {
    key: i,
    x1: Number((400 + rInner * Math.cos(angleRad)).toFixed(2)),
    y1: Number((400 + rInner * Math.sin(angleRad)).toFixed(2)),
    x2: Number((400 + rOuter * Math.cos(angleRad)).toFixed(2)),
    y2: Number((400 + rOuter * Math.sin(angleRad)).toFixed(2)),
    isMajor,
    isCardinal,
  }
})

function TableAtmosphereBackdrop({ phaseKind }: { phaseKind?: PhaseKind }) {
  const motionLevel = useMotionLevel()
  const layerStrength = motionLevel === 'narrative' ? 0.8 : 1
  const transition = {
    duration: motionLevel === 'off' ? 0 : 0.42,
    ease: MOTION_EASE,
  }

  return (
    <>
      {/* Day sunlit parchment wash (upper-left warmth) */}
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={{ opacity: phaseKind === 'day' ? layerStrength : 0 }}
        transition={transition}
        className="table-atmosphere-layer z-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 26% 20%, rgb(255 251 241 / 0.58), transparent 64%)',
        }}
      />
      {/* Night twilight perimeter vignette + candlelit center crystal glow */}
      <motion.div
        aria-hidden="true"
        initial={false}
        animate={{ opacity: phaseKind === 'night' ? layerStrength : 0 }}
        transition={transition}
        className="table-atmosphere-layer z-0"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 92% 92% at 50% 50%, transparent 44%, rgb(41 66 86 / 0.14) 100%), radial-gradient(circle at 50% 50%, rgb(201 169 110 / 0.22) 0%, rgb(201 169 110 / 0.07) 36%, transparent 62%)',
        }}
      />
    </>
  )
}

function TableAtmosphereIndicator({ phaseKind }: { phaseKind?: PhaseKind }) {
  const motionLevel = useMotionLevel()
  const atmosphere: 'day' | 'night' | 'neutral' =
    phaseKind === 'day' ? 'day' : phaseKind === 'night' ? 'night' : 'neutral'
  const transition = {
    duration: motionLevel === 'off' ? 0 : 0.42,
    ease: MOTION_EASE,
  }

  return (
    <motion.div
      aria-hidden="true"
      data-testid="table-atmosphere-indicator"
      data-phase-atmosphere={atmosphere}
      initial={false}
      animate={{ opacity: atmosphere === 'neutral' ? 0 : 0.72 }}
      transition={transition}
      className="pointer-events-none absolute top-2 right-2 z-20 select-none sm:top-2.5 sm:right-2.5"
    >
      {atmosphere === 'day' ? (
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          className="text-[var(--brass)]"
        >
          <circle cx="9" cy="9" r="3.2" stroke="currentColor" strokeWidth="1" />
          <path
            d="M9 1.6v2.2M9 14.2v2.2M1.6 9h2.2M14.2 9h2.2M3.8 3.8l1.6 1.6M12.6 12.6l1.6 1.6M14.2 3.8l-1.6 1.6M5.4 12.6l-1.6 1.6"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeLinecap="round"
          />
        </svg>
      ) : atmosphere === 'night' ? (
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          fill="none"
          className="text-[var(--crystal)]"
        >
          <path
            d="M11.8 3.3a5.8 5.8 0 1 0 3.2 9.4A4.6 4.6 0 0 1 11.8 3.3Z"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path
            d="M13.6 4.2v2.4M12.4 5.4h2.4"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeLinecap="round"
          />
        </svg>
      ) : null}
    </motion.div>
  )
}

function AstrolabeBackdrop() {
  const flags = useAmbientRuntime()
  const outerRot = useMotionValue(0)
  const innerRot = useMotionValue(0)

  useEffect(() => {
    if (!flags.runConstellations) return
    const ctrlOuter = animate(outerRot, outerRot.get() + 360, {
      duration: 240,
      repeat: Infinity,
      ease: 'linear',
    })
    const ctrlInner = animate(innerRot, innerRot.get() - 360, {
      duration: 300,
      repeat: Infinity,
      ease: 'linear',
    })
    return () => {
      ctrlOuter.stop()
      ctrlInner.stop()
    }
  }, [flags.runConstellations, outerRot, innerRot])

  return (
    <svg
      aria-hidden="true"
      data-testid="round-table-astrolabe"
      data-astrolabe-active={flags.runConstellations ? 'true' : 'false'}
      className="pointer-events-none absolute inset-0 size-full text-[var(--brass)] select-none"
      fill="none"
      viewBox="0 0 800 800"
    >
      {/* Recessed architectural drafting tabletop plinth disc */}
      <circle
        cx="400"
        cy="400"
        r="342"
        fill="rgb(239 232 216 / 0.38)"
        stroke="rgb(191 169 138 / 0.42)"
        strokeWidth="0.75"
      />
      <circle
        cx="400"
        cy="400"
        r="340.5"
        stroke="rgb(251 248 240 / 0.65)"
        strokeWidth="0.75"
      />

      {/* 48 peripheral azimuth calibration degree ticks */}
      <g>
        {AZIMUTH_CALIBRATION_TICKS.map((tick) => (
          <line
            key={tick.key}
            x1={tick.x1}
            y1={tick.y1}
            x2={tick.x2}
            y2={tick.y2}
            stroke="currentColor"
            strokeOpacity={tick.isCardinal ? 0.42 : tick.isMajor ? 0.3 : 0.18}
            strokeWidth={tick.isCardinal ? 1.1 : tick.isMajor ? 0.9 : 0.7}
          />
        ))}
      </g>

      <g opacity="0.14">
        <g transform="translate(400 400)">
          <motion.g style={{ rotate: outerRot }}>
            <g transform="translate(-400 -400)">
              <circle
                cx="400"
                cy="400"
                r="360"
                stroke="currentColor"
                strokeDasharray="2 7"
                strokeWidth="1.1"
              />
            </g>
          </motion.g>
        </g>
        <circle cx="400" cy="400" r="342" stroke="currentColor" strokeWidth="1.2" />
        <g transform="translate(400 400)">
          <motion.g style={{ rotate: innerRot }}>
            <g transform="translate(-400 -400)">
              <circle
                cx="400"
                cy="400"
                r="298"
                stroke="currentColor"
                strokeDasharray="7 5"
                strokeWidth="1"
              />
            </g>
          </motion.g>
        </g>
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
          fontFamily="var(--font-serif)"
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
          fontFamily="var(--font-serif)"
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
          fontFamily="var(--font-serif)"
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
          fontFamily="var(--font-serif)"
          fontSize="15"
          fontWeight="600"
        >
          IX
        </text>
      </g>
    </svg>
  )
}

function formatSingleStatusSource(
  attr: StatusSourceAttribution,
  playersById: ReadonlyMap<string, Player | EffectivePlayer>,
  rolesById: ReadonlyMap<string, RoleDef>,
  locale: 'zh-CN' | 'en',
): string {
  const isEn = locale === 'en'
  const sourcePlayer = attr.sourcePlayerId
    ? playersById.get(attr.sourcePlayerId)
    : undefined
  const seatPrefix = sourcePlayer
    ? isEn
      ? `#${sourcePlayer.seatIndex + 1} ${sourcePlayer.name}`
      : `${sourcePlayer.seatIndex + 1}号 ${sourcePlayer.name}`
    : ''
  const roleDef = attr.sourceRoleId ? rolesById.get(attr.sourceRoleId) : undefined
  const roleLabel = roleDef
    ? localizeRoleName(roleDef, locale)
    : attr.sourceRoleName ?? ''
  const kindLabel =
    attr.sourceKind === 'manual'
      ? isEn
        ? 'Manual'
        : '手动'
      : isEn
        ? 'Log'
        : '日志'
  const core = [seatPrefix, roleLabel].filter(Boolean).join(' ')
  if (!core) return kindLabel
  return isEn ? `${core} (${kindLabel})` : `${core}（${kindLabel}）`
}

function formatStatusSourcesSummary(
  attributions: readonly StatusSourceAttribution[] | undefined,
  playersById: ReadonlyMap<string, Player | EffectivePlayer>,
  rolesById: ReadonlyMap<string, RoleDef>,
  locale: 'zh-CN' | 'en',
): string {
  if (!attributions || attributions.length === 0) return ''
  const parts: string[] = []
  for (const attr of attributions) {
    const text = formatSingleStatusSource(attr, playersById, rolesById, locale)
    if (text && !parts.includes(text)) parts.push(text)
  }
  if (parts.length === 0) return ''
  const joined = parts.join(locale === 'en' ? '; ' : '、')
  return locale === 'en' ? `Source: ${joined}` : `来源：${joined}`
}

function SeatStatusQuickManager({
  match,
  players,
  playersById,
  rolesById,
  player,
  liveStatus,
  statusSync,
  onUpdateStatusOverrides,
  onJumpToEvent,
  onClose,
}: {
  match: Match
  players: readonly (Player | EffectivePlayer)[]
  playersById: ReadonlyMap<string, Player | EffectivePlayer>
  rolesById: ReadonlyMap<string, RoleDef>
  player: Player | EffectivePlayer
  liveStatus?: PlayerLiveStatus
  statusSync: PlayerStatusSyncResult
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  onJumpToEvent?: (eventId: string) => void
  onClose: () => void
}) {
  const { locale, t } = useLocale()
  const [sourcePlayerId, setSourcePlayerId] = useState('')
  const [customInput, setCustomInput] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const deathState = resolvePlayerDeathState(liveStatus)
  const pillItems = buildStatusPillItems(
    liveStatus,
    statusSync.customStatusColors,
    locale,
  )
  const builtinToggles = getBuiltinConditionToggles(locale)
  const hasNoAbility = Boolean(
    liveStatus?.customStatuses.includes(NO_ABILITY_STATUS_LABEL),
  )

  const buildManualSource = (): ManualStatusSourceInput | undefined => {
    if (!sourcePlayerId) return undefined
    const sp = playersById.get(sourcePlayerId)
    if (!sp) return undefined
    const { trueRole } = resolveSeatRoles(sp, match.script.roles, locale)
    return {
      sourcePlayerId: sp.id,
      ...(trueRole
        ? {
            sourceRoleId: trueRole.id,
            sourceRoleName: localizeRoleName(trueRole, locale),
          }
        : {}),
    }
  }

  const deathOptions: ReadonlyArray<{
    state: PlayerDeathState
    label: string
    hint?: string
    activeClass: string
  }> = [
    {
      state: 'alive',
      label: t('editor:deathState.alive'),
      activeClass:
        'border-[var(--brass)] bg-[var(--bg-elevated)] font-semibold text-[var(--ink)]',
    },
    {
      state: 'fake-dead',
      label: t('editor:deathState.fakeDead'),
      hint: t('editor:deathState.fakeDeadDesc'),
      activeClass:
        'border-dashed border-[#35536B] bg-[#35536B]/14 font-semibold text-[#263D50]',
    },
    {
      state: 'living-corpse',
      label: t('editor:deathState.livingCorpse'),
      hint: t('editor:deathState.livingCorpseDesc'),
      activeClass:
        'border-[#7A2A48] bg-[#7A2A48]/14 font-semibold text-[#6F2B27]',
    },
    {
      state: 'dead',
      label: t('editor:deathState.dead'),
      activeClass:
        'border-[var(--ink)] bg-[var(--ink)] text-[#FBF8F0] font-semibold',
    },
  ]

  const isRealDead = isRealGrimoireDead(liveStatus)

  return (
    <div
      data-testid="seating-circle-status-manager"
      className="relative z-20 mt-2.5 rounded-[2px] border border-[var(--brass)]/75 bg-[var(--bg-panel)]/95 p-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)]/75 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--ink)]">
              {match.settings.showSeatNumbers
                ? `${player.seatIndex + 1}. ${player.name}`
                : player.name}
            </span>
            <span className="text-[11px] text-[var(--ink-muted)]">
              {t('editor:statusSource.seatStatusTitle')}
            </span>
            {isRealDead && deathState === 'living-corpse' ? (
              <span className="rounded-[2px] border border-[#8E3B36]/45 bg-[#8E3B36]/10 px-1 py-px text-[10px] font-medium text-[#6F2B27]">
                {t('editor:deathState.livingCorpseDesc')}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {liveStatus?.hasManualOverride && onUpdateStatusOverrides ? (
            <button
              type="button"
              data-testid="seat-circle-reset-overrides-btn"
              onClick={() =>
                onUpdateStatusOverrides(
                  resetPlayerStatusOverrides(match, player.id),
                )
              }
              className="btn-ghost min-h-7 px-2 text-[11px] text-[var(--accent-soft)]"
            >
              {t('editor:seatingStatus.resetSync')}
            </button>
          ) : null}
          <button
            type="button"
            data-testid="seat-circle-status-manager-close"
            onClick={onClose}
            className="btn-ghost min-h-7 px-2 text-xs text-[var(--ink-muted)]"
          >
            {t('common:actions.close')}
          </button>
        </div>
      </div>

      {/* 4-state mutually exclusive death state switcher */}
      {onUpdateStatusOverrides ? (
        <div className="mt-2.5">
          <p className="text-[11px] font-medium text-[var(--ink-muted)]">
            {t('editor:statusSource.deathStateLabel')}
          </p>
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {deathOptions.map((opt) => {
              const active = deathState === opt.state
              return (
                <button
                  key={opt.state}
                  type="button"
                  aria-pressed={active}
                  title={opt.hint ?? opt.label}
                  data-testid={`seat-death-state-btn-${opt.state}`}
                  onClick={() =>
                    onUpdateStatusOverrides(
                      setPlayerDeathStateOverride(
                        match,
                        statusSync,
                        player.id,
                        opt.state,
                      ),
                    )
                  }
                  className={`min-h-8 rounded-[2px] border px-2 py-1 text-xs transition-colors ${
                    active
                      ? opt.activeClass
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:border-[var(--brass)]/75 hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Active statuses with source attribution & jump-to-event */}
      {pillItems.length > 0 ? (
        <div className="mt-2.5">
          <p className="text-[11px] font-medium text-[var(--ink-muted)]">
            {t('editor:statusSource.activeStatusesLabel')}
          </p>
          <ul className="mt-1.5 space-y-1">
            {pillItems.map((item) => {
              const sources = liveStatus?.statusSources?.[item.key] ?? []
              return (
                <li
                  key={item.key}
                  data-testid={`seat-status-detail-${item.key}`}
                  className="flex flex-wrap items-center justify-between gap-1.5 rounded-[2px] border border-[var(--line)]/75 bg-[var(--bg-elevated)] px-2 py-1 text-[11px]"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      style={item.pillStyle}
                      className="rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium leading-none"
                    >
                      {item.label}
                    </span>
                    {sources.length > 0 ? (
                      <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                        {sources.map((attr, idx) => {
                          const srcText = formatSingleStatusSource(
                            attr,
                            playersById,
                            rolesById,
                            locale,
                          )
                          return (
                            <span
                              key={`${attr.sourceEventId ?? 'manual'}-${attr.sourcePlayerId ?? idx}-${idx}`}
                              className="inline-flex items-center gap-1"
                            >
                              <span>
                                {t('editor:statusSource.sourcePrefix')}
                                {srcText}
                              </span>
                              {attr.sourceEventId && onJumpToEvent ? (
                                <button
                                  type="button"
                                  data-testid={`seat-status-jump-${item.key}`}
                                  onClick={() =>
                                    onJumpToEvent(attr.sourceEventId!)
                                  }
                                  className="rounded-[2px] border border-[var(--crystal)]/45 bg-[var(--crystal)]/8 px-1.5 py-px text-[10px] font-medium text-[var(--crystal)] hover:bg-[var(--crystal)]/15"
                                >
                                  {t('editor:statusSource.jumpToEvent')}
                                </button>
                              ) : null}
                            </span>
                          )
                        })}
                      </span>
                    ) : null}
                  </div>
                  {onUpdateStatusOverrides ? (
                    <button
                      type="button"
                      aria-label={t('editor:seatingStatus.removePillAria', {
                        label: item.label,
                      })}
                      onClick={() =>
                        onUpdateStatusOverrides(
                          removePlayerStatusOverride(
                            match,
                            statusSync,
                            player.id,
                            item.key,
                          ),
                        )
                      }
                      className="rounded px-1.5 py-0.5 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--danger)]"
                    >
                      ×
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}

      {/* Manual status add with optional source player */}
      {onUpdateStatusOverrides ? (
        <div className="mt-2.5 space-y-2 border-t border-[var(--line)]/65 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
              <span className="shrink-0">
                {t('editor:statusSource.optionalSourceLabel')}
              </span>
              <select
                data-testid="seat-status-source-player-select"
                value={sourcePlayerId}
                onChange={(e) => setSourcePlayerId(e.target.value)}
                className="min-h-7 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
              >
                <option value="">
                  {t('editor:statusSource.noSourceOption')}
                </option>
                {players.map((p) => {
                  const { trueRole } = resolveSeatRoles(
                    p,
                    match.script.roles,
                    locale,
                  )
                  const rName = trueRole
                    ? localizeRoleName(trueRole, locale)
                    : ''
                  return (
                    <option key={p.id} value={p.id}>
                      {p.seatIndex + 1}. {p.name}
                      {rName ? ` · ${rName}` : ''}
                    </option>
                  )
                })}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {builtinToggles.map((item) => {
              const active = Boolean(liveStatus?.conditions.includes(item.id))
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`seat-circle-toggle-${item.id}`}
                  style={active ? item.activeStyle : undefined}
                  onClick={() =>
                    onUpdateStatusOverrides(
                      togglePlayerStatusOverride(
                        match,
                        statusSync,
                        player.id,
                        item.id,
                        active ? undefined : buildManualSource(),
                      ),
                    )
                  }
                  className={
                    active
                      ? 'rounded-[2px] border px-2 py-1 text-[11px] transition-colors'
                      : 'rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
                  }
                >
                  {active ? `${item.label} ×` : `+ ${item.label}`}
                </button>
              )
            })}
            <button
              type="button"
              aria-pressed={hasNoAbility}
              data-testid="seat-circle-toggle-no-ability"
              onClick={() =>
                onUpdateStatusOverrides(
                  togglePlayerStatusOverride(
                    match,
                    statusSync,
                    player.id,
                    NO_ABILITY_STATUS_KEY,
                    hasNoAbility ? undefined : buildManualSource(),
                  ),
                )
              }
              className={
                hasNoAbility
                  ? 'rounded-[2px] border border-[var(--accent)]/60 bg-[var(--accent)]/12 px-2 py-1 text-[11px] font-medium text-[var(--accent)]'
                  : 'rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
              }
            >
              {hasNoAbility
                ? `${localizeCustomStatusLabel(NO_ABILITY_STATUS_LABEL, locale)} ×`
                : `+ ${localizeCustomStatusLabel(NO_ABILITY_STATUS_LABEL, locale)}`}
            </button>
          </div>

          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = customInput.trim()
              if (!trimmed) return
              onUpdateStatusOverrides(
                addPlayerCustomStatusOverride(
                  match,
                  statusSync,
                  player.id,
                  trimmed,
                  buildManualSource(),
                ),
              )
              setCustomInput('')
            }}
          >
            <input
              type="text"
              data-testid="seat-circle-custom-status-input"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder={t('editor:statusSource.customStatusLabel')}
              className="min-h-7 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
            />
            <button
              type="submit"
              data-testid="seat-circle-custom-status-add"
              disabled={!customInput.trim()}
              className="btn-secondary min-h-7 shrink-0 px-2.5 text-xs font-medium"
            >
              {t('editor:seatingStatus.add')}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  )
}

function RoundTableCenterpiece({
  scriptName,
  playerCount,
  townSquareAliveCount,
  majorityThreshold,
  logoUrl,
  onLogoError,
  compact,
  centerSizeClass,
}: {
  scriptName: string
  playerCount: number
  townSquareAliveCount?: number
  majorityThreshold?: number
  logoUrl?: string
  onLogoError: () => void
  compact: boolean
  centerSizeClass: string
}) {
  const { t } = useLocale()
  const aliveSummaryLabel =
    townSquareAliveCount !== undefined && majorityThreshold !== undefined
      ? t('editor:deathState.townSquareAliveSummary', {
          alive: townSquareAliveCount,
          total: playerCount,
          majority: majorityThreshold,
        })
      : null
  const motionOn = useMotionEnabled()
  const [hovered, setHovered] = useState(false)
  const scriptKey = `${scriptName}|${logoUrl ?? ''}`
  const prevScriptKeyRef = useRef(scriptKey)
  const [recalSeq, setRecalSeq] = useState(0)

  useEffect(() => {
    if (prevScriptKeyRef.current !== scriptKey) {
      prevScriptKeyRef.current = scriptKey
      setRecalSeq((seq) => seq + 1)
    }
  }, [scriptKey])

  const calibrationRing =
    recalSeq > 0 && motionOn ? (
      <svg
        key={`recal-ring-${recalSeq}`}
        aria-hidden="true"
        data-testid="round-table-recalibration-ring"
        viewBox="0 0 120 120"
        fill="none"
        className="pointer-events-none absolute -inset-2 z-20 size-[calc(100%+1rem)] select-none"
      >
        <g transform="translate(60 60)">
          <motion.g
            initial={{ rotate: 0, opacity: 0 }}
            animate={{ rotate: 180, opacity: [0, 0.85, 0] }}
            transition={{ duration: 0.38, ease: MOTION_EASE }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          >
            <circle cx="0" cy="0" r="56" fill="transparent" />
            <circle
              cx="0"
              cy="0"
              r="53"
              stroke="#9C7A3C"
              strokeWidth="1"
              strokeDasharray="6 4"
            />
            <polygon points="0,-55 2.5,-52.5 0,-50 -2.5,-52.5" fill="#8E3B36" />
            <polygon points="0,50 2.5,52.5 0,55 -2.5,52.5" fill="#9C7A3C" />
            <line x1="-55" y1="0" x2="-49" y2="0" stroke="#9C7A3C" strokeWidth="1" />
            <line x1="49" y1="0" x2="55" y2="0" stroke="#9C7A3C" strokeWidth="1" />
          </motion.g>
        </g>
      </svg>
    ) : null

  if (logoUrl) {
    return (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          className={`pointer-events-auto relative flex flex-col items-center justify-center text-center ${centerSizeClass}`}
          data-testid="round-table-center-logo"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <CrystalMistOverlay hovered={hovered} part="halo" />
          {calibrationRing}
          <div className="relative z-10 flex max-h-[74%] w-full flex-1 items-center justify-center">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.img
                key={logoUrl}
                src={logoUrl}
                alt={scriptName}
                referrerPolicy="no-referrer"
                onError={onLogoError}
                initial={motionOn ? { opacity: 0, scale: 0.94 } : false}
                animate={{ opacity: 1, scale: 1 }}
                exit={
                  motionOn
                    ? {
                        opacity: 0,
                        scale: 1.03,
                        transition: { duration: 0.14, ease: MOTION_EASE_IN },
                      }
                    : { opacity: 0, transition: { duration: 0 } }
                }
                transition={{ duration: motionOn ? 0.22 : 0, ease: MOTION_EASE }}
                className="max-h-full max-w-[92%] object-contain drop-shadow-[0_2px_6px_rgb(43_36_29_/_0.14)]"
              />
            </AnimatePresence>
          </div>
          <span className="relative z-10 mt-1 text-[11px] font-medium text-[var(--ink-muted)] tabular-nums drop-shadow-[0_1px_1px_rgb(251_248_240_/_0.92)]">
            {t('editor:circle.playerCount', { count: playerCount })}
          </span>
          {aliveSummaryLabel ? (
            <span
              data-testid="round-table-alive-summary"
              title={aliveSummaryLabel}
              className="relative z-10 mt-0.5 max-w-[96%] truncate rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)]/85 px-1.5 py-px text-[9.5px] font-medium text-[var(--ink)] tabular-nums"
            >
              {aliveSummaryLabel}
            </span>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div className={`relative ${centerSizeClass}`}>
        <CrystalMistOverlay hovered={hovered} part="halo" />
        {calibrationRing}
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
          <div className="relative z-10 flex w-full flex-col items-center justify-center px-[16%]">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={scriptName}
                initial={motionOn ? { opacity: 0, y: 4 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={
                  motionOn
                    ? {
                        opacity: 0,
                        y: -4,
                        transition: { duration: 0.14, ease: MOTION_EASE_IN },
                      }
                    : { opacity: 0, transition: { duration: 0 } }
                }
                transition={{ duration: motionOn ? 0.22 : 0, ease: MOTION_EASE }}
                className={`font-manuscript line-clamp-2 max-w-full break-words leading-snug font-semibold text-[var(--ink)] ${
                  compact ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'
                }`}
              >
                {scriptName}
              </motion.div>
            </AnimatePresence>
            <span
              aria-hidden="true"
              className="my-1 h-px w-7 bg-[var(--brass)]/60"
            />
            <div className="text-[10px] font-medium text-[var(--ink-muted)] tabular-nums sm:text-[11px]">
              {t('editor:circle.playerCount', { count: playerCount })}
            </div>
            {aliveSummaryLabel ? (
              <div
                data-testid="round-table-alive-summary"
                title={aliveSummaryLabel}
                className="mt-0.5 max-w-full truncate text-[9px] font-medium text-[var(--crystal)] tabular-nums sm:text-[10px]"
              >
                {aliveSummaryLabel}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

type SeatNightBadgeItem = {
  key: string
  rank: number
  source: 'main' | 'gained'
  roleLabel: string
  logged: boolean
  exhausted: boolean
  isNext: boolean
}

const ARC_HIGHLIGHT_BORDER: Record<AstrolabeArcTone, string> = {
  carmine: 'border-[var(--accent)]/85 bg-[var(--accent)]/[0.04]',
  crystal: 'border-[var(--crystal)]/85 bg-[var(--crystal)]/[0.04]',
  brass: 'border-[var(--brass)]/85 bg-[var(--brass)]/[0.05]',
}

function ReplayStagePhaseRuler({
  banner,
  motionScale = 1,
}: {
  banner: {
    key: string
    code: string
    label: string
    kind: PhaseKind
  } | null
  motionScale?: number
}) {
  const motionOn = useMotionEnabled()
  const enterDur = motionOn ? Math.max(0.11, 0.2 * motionScale) : 0
  const exitDur = motionOn ? Math.max(0.08, 0.15 * motionScale) : 0
  return (
    <div className="pointer-events-none absolute top-2.5 left-2.5 z-30 sm:top-3 sm:left-3">
      <AnimatePresence mode="popLayout">
        {banner ? (
          <motion.div
            key={banner.key}
            data-testid="replay-phase-cut-banner"
            initial={motionOn ? { opacity: 0, y: -5 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              y: -3,
              transition: { duration: exitDur, ease: MOTION_EASE_IN },
            }}
            transition={{ duration: enterDur, ease: MOTION_EASE }}
            className={`inline-flex items-center gap-1.5 rounded-[3px] border bg-[var(--bg-elevated)]/95 px-2.5 py-1 shadow-xs ${
              banner.kind === 'night'
                ? 'border-[var(--crystal)]'
                : banner.kind === 'day'
                  ? 'border-[var(--accent)]'
                  : 'border-[var(--brass)]'
            }`}
          >
            <span className="text-[11px] font-semibold text-[var(--brass)] tabular-nums">
              {banner.code}
            </span>
            <span className="heading-card text-xs text-[var(--ink)]">
              {banner.label}
            </span>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

function ArcTravellingDiamond({
  arc,
  color,
  motionOn,
  motionScale = 1,
}: {
  arc: AstrolabeArcGeometry
  color: string
  motionOn: boolean
  motionScale?: number
}) {
  const t = useMotionValue(0)
  const opacity = useTransform(t, [0, 0.18, 0.82, 1], [0, 1, 1, 0])
  const x = useTransform(() => {
    const p = t.get()
    const u = 1 - p
    return u * u * arc.startX + 2 * u * p * arc.cpX + p * p * arc.endX
  })
  const y = useTransform(() => {
    const p = t.get()
    const u = 1 - p
    return u * u * arc.startY + 2 * u * p * arc.cpY + p * p * arc.endY
  })

  useEffect(() => {
    if (!motionOn) return
    t.set(0)
    const ctrl = animate(t, 1, {
      duration: Math.max(0.18, 0.52 * motionScale),
      delay: Math.max(0.04, 0.1 * motionScale),
      ease: [0.4, 0, 0.2, 1],
    })
    return () => ctrl.stop()
  }, [arc.key, motionOn, motionScale, t])

  if (!motionOn) return null

  return (
    <motion.polygon
      points="0,-5.5 5.5,0 0,5.5 -5.5,0"
      fill={color}
      style={{ x, y, opacity }}
    />
  )
}

function AstrolabeArcOverlay({
  players,
  radiusPct,
  narrativeArcs,
  motionScale = 1,
}: {
  players: readonly Player[]
  radiusPct: number
  narrativeArcs: SeatingNarrativeArcs | null
  motionScale?: number
}) {
  const motionOn = useMotionEnabled()
  const arcs = useMemo(() => {
    if (!narrativeArcs || narrativeArcs.arcs.length === 0) return []
    return buildAstrolabeArcGeometries(
      narrativeArcs.arcs,
      players,
      radiusPct,
      narrativeArcs.activeEventId,
    )
  }, [narrativeArcs, players, radiusPct])

  const hasActiveFocus = Boolean(narrativeArcs?.activeEventId)

  return (
    <svg
      aria-hidden="true"
      data-testid="round-table-narrative-arcs"
      className="pointer-events-none absolute inset-0 z-[5] size-full select-none"
      fill="none"
      viewBox="0 0 800 800"
    >
      <AnimatePresence initial={false}>
        {arcs.map((arc) => {
          const color = ASTROLABE_ARC_HEX[arc.tone]
          const targetOpacity = arc.emphasized
            ? 0.9
            : hasActiveFocus
              ? 0.13
              : 0.34
          const diamond = `${arc.startX},${arc.startY - 5.4} ${arc.startX + 5.4},${arc.startY} ${arc.startX},${arc.startY + 5.4} ${arc.startX - 5.4},${arc.startY}`
          return (
            <motion.g
              key={arc.key}
              data-testid="round-table-arc-item"
              data-arc-emphasized={arc.emphasized ? 'true' : 'false'}
              data-arc-tone={arc.tone}
              initial={motionOn ? { opacity: 0 } : false}
              animate={{ opacity: targetOpacity }}
              exit={{
                opacity: 0,
                transition: {
                  duration: motionOn ? (arc.emphasized ? 0.15 : 0.13) : 0,
                  ease: [0.4, 0, 1, 1],
                },
              }}
              transition={{
                duration: motionOn ? (arc.emphasized ? 0.22 : 0.16) : 0,
                ease: MOTION_EASE,
              }}
            >
              <motion.path
                d={arc.pathD}
                stroke={color}
                strokeWidth={arc.emphasized ? 2 : 1.45}
                strokeLinecap="round"
                initial={motionOn ? { pathLength: 0 } : false}
                animate={{ pathLength: 1 }}
                transition={{
                  duration: motionOn
                    ? arc.emphasized
                      ? Math.max(0.12, 0.34 * motionScale)
                      : Math.max(0.1, 0.22 * motionScale)
                    : 0,
                  ease: MOTION_EASE,
                }}
              />
              <polygon points={diamond} fill={color} />
              <motion.path
                d={arc.arrowD}
                stroke={color}
                strokeWidth={arc.emphasized ? 1.9 : 1.4}
                strokeLinecap="square"
                initial={motionOn ? { opacity: 0 } : false}
                animate={{ opacity: 1 }}
                transition={{
                  duration: motionOn ? Math.max(0.08, 0.15 * motionScale) : 0,
                  delay:
                    motionOn && arc.emphasized
                      ? Math.max(0.06, 0.14 * motionScale)
                      : 0,
                  ease: MOTION_EASE,
                }}
              />
              {arc.emphasized ? (
                <ArcTravellingDiamond
                  arc={arc}
                  color={color}
                  motionOn={motionOn}
                  motionScale={motionScale}
                />
              ) : null}
            </motion.g>
          )
        })}
      </AnimatePresence>
    </svg>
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
  playersById,
  rolesById,
  selected,
  managing,
  showSeat,
  tokenWidth,
  iconSize,
  compactText,
  badgeSize,
  nightFocus,
  nightBadges,
  dimmedByNightFilter,
  isNextNightActor,
  isLoggedNightActor,
  arcHighlightTone = null,
  nextHighlightLayoutId,
  selectionLayoutId,
  enableSeatLayout,
  layoutDep,
  style,
  draggable = false,
  isDraggingSource = false,
  isDragSwapTarget = false,
  onPointerDown,
  onClick,
  onToggleManage,
}: {
  player: Player | EffectivePlayer
  role?: RoleDef
  overrideRole?: RoleDef
  trueRole?: RoleDef
  roleLabel: string
  liveStatus?: PlayerLiveStatus
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>
  playersById: ReadonlyMap<string, Player | EffectivePlayer>
  rolesById: ReadonlyMap<string, RoleDef>
  selected: boolean
  managing: boolean
  showSeat: boolean
  tokenWidth: string
  iconSize: number
  compactText: boolean
  badgeSize: number
  nightFocus: 'all' | 'first' | 'other'
  nightBadges: readonly SeatNightBadgeItem[]
  dimmedByNightFilter: boolean
  isNextNightActor: boolean
  isLoggedNightActor: boolean
  arcHighlightTone?: AstrolabeArcTone | null
  nextHighlightLayoutId?: string
  selectionLayoutId?: string
  enableSeatLayout: boolean
  layoutDep: string
  style: CSSProperties
  draggable?: boolean
  isDraggingSource?: boolean
  isDragSwapTarget?: boolean
  onPointerDown?: (e: ReactPointerEvent<HTMLButtonElement>) => void
  onClick: () => void
  onToggleManage?: () => void
}) {
  const { locale, isEn, t } = useLocale()
  const motionOn = useMotionEnabled()
  const deathState = resolvePlayerDeathState(liveStatus)
  const isTrueDead = deathState === 'dead'
  const isFakeDead = deathState === 'fake-dead'
  const isLivingCorpse = deathState === 'living-corpse'
  const effectiveAlignment =
    'alignment' in player && player.alignment !== undefined
      ? player.alignment
      : defaultAlignmentForFaction(trueRole?.faction)
  const effectiveAlignmentColor =
    'alignmentColor' in player ? player.alignmentColor : undefined
  const alignmentColor = toParchmentMentionInk(
    resolvePlayerMentionColor(
      trueRole,
      effectiveAlignment,
      effectiveAlignmentColor,
    ),
  )
  const customAlignLabel = customAlignmentName(effectiveAlignment)
  const pillItems: StatusPillItem[] = buildStatusPillItems(
    liveStatus,
    customStatusColors,
    locale,
  )
  const visiblePills = pillItems.slice(0, 2)
  const extraCount = Math.max(0, pillItems.length - visiblePills.length)
  const statusTitleSuffix =
    pillItems.length > 0
      ? t('editor:circle.statusTag', {
          statuses: pillItems
            .map((p) => {
              const srcSummary = formatStatusSourcesSummary(
                liveStatus?.statusSources?.[p.key],
                playersById,
                rolesById,
                locale,
              )
              return srcSummary ? `${p.label}（${srcSummary}）` : p.label
            })
            .join(isEn ? ', ' : '、'),
        })
      : ''
  const deathTitleTag = isTrueDead
    ? t('editor:circle.deadTag')
    : isFakeDead
      ? isEn
        ? ' [Fake Dead]'
        : ' [假死]'
      : isLivingCorpse
        ? isEn
          ? ' [Living Corpse]'
          : ' [活尸]'
        : ''
  const customAlignSuffix = customAlignLabel ? ` · ${customAlignLabel}` : ''
  const manageHintSuffix = onToggleManage
    ? t('editor:circle.manageHintSuffix')
    : ''
  const isFocusedSeat =
    !isDraggingSource &&
    (selected || isNextNightActor)

  const roleSig = `${role?.id ?? ''}|${overrideRole?.id ?? ''}|${effectiveAlignment}`
  const prevRoleSigRef = useRef(roleSig)
  const [flipSeq, setFlipSeq] = useState(0)
  const flipRotateY = useMotionValue(0)

  useEffect(() => {
    if (prevRoleSigRef.current === roleSig) return
    prevRoleSigRef.current = roleSig
    setFlipSeq((seq) => seq + 1)
    if (!motionOn) {
      flipRotateY.set(0)
      return
    }
    const ctrl = animate(flipRotateY, [0, 14, 0], {
      duration: 0.36,
      ease: MOTION_EASE,
    })
    return () => ctrl.stop()
  }, [roleSig, motionOn, flipRotateY])

  const seatDelay = motionOn ? Math.min(player.seatIndex, 12) * 0.02 : 0

  return (
    <motion.div
      data-testid={`seat-circle-token-${player.id}`}
      data-seat-player-id={player.id}
      data-next-actor={isNextNightActor ? 'true' : undefined}
      layout={motionOn && enableSeatLayout && !isDraggingSource ? 'position' : false}
      layoutDependency={enableSeatLayout ? layoutDep : undefined}
      initial={motionOn ? { opacity: 0, scale: 0.88 } : false}
      animate={{ opacity: 1, scale: 1 }}
      transition={{
        opacity: { duration: motionOn ? 0.22 : 0, delay: seatDelay, ease: MOTION_EASE },
        scale: { duration: motionOn ? 0.24 : 0, delay: seatDelay, ease: MOTION_EASE },
        layout: motionSpring(motionOn, MOTION_SPRINGS.smooth),
      }}
      style={{ ...style, width: tokenWidth, x: '-50%', y: '-50%' }}
      onContextMenu={
        onToggleManage
          ? (e) => {
              e.preventDefault()
              onToggleManage()
            }
          : undefined
      }
      className={`group absolute ${
        isNextNightActor || selected || managing || isDragSwapTarget
          ? 'z-20'
          : 'z-10 hover:z-20'
      }`}
    >
      <div
        style={{ perspective: 600 }}
        className={`relative ${
          motionOn ? 'transition-transform duration-150 ease-out' : ''
        } ${isFocusedSeat ? '-translate-y-0.5' : ''} ${
          isDraggingSource
            ? 'opacity-35'
            : dimmedByNightFilter
              ? 'opacity-45 hover:opacity-90'
              : ''
        }`}
      >
      <motion.div
        style={{ rotateY: flipRotateY }}
        className="relative"
      >
      {flipSeq > 0 && motionOn ? (
        <motion.span
          key={`role-flip-ring-${flipSeq}`}
          aria-hidden="true"
          data-testid={`seat-role-flip-ring-${player.id}`}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: [0, 0.85, 0], scale: [0.96, 1.07] }}
          transition={{ duration: 0.36, ease: MOTION_EASE }}
          style={{ borderColor: alignmentColor ?? 'var(--brass)' }}
          className="pointer-events-none absolute -inset-[3px] z-20 rounded-[5px] border"
        />
      ) : null}
      {isNextNightActor && nextHighlightLayoutId && (
        <motion.span
          layoutId={nextHighlightLayoutId}
          data-testid="night-next-highlight-card"
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-[2px] z-0 rounded-[5px] border-2 ${
            nightFocus === 'first'
              ? 'border-[var(--accent)] bg-[var(--accent)]/[0.07] ring-1 ring-[var(--accent)]/30'
              : 'border-[var(--crystal)] bg-[var(--crystal)]/[0.07] ring-1 ring-[var(--crystal)]/30'
          }`}
          transition={motionOn ? NARRATIVE_SPRING.nightNext : { duration: 0 }}
        />
      )}

      {selected && selectionLayoutId && (
        <motion.span
          layoutId={selectionLayoutId}
          data-testid="seat-selected-frame"
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] z-0 rounded-[5px] border-2 border-[var(--brass)] bg-[var(--brass)]/[0.06] ring-1 ring-[var(--brass)]/30"
          transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
        />
      )}

      {!selected && !isNextNightActor && isDragSwapTarget && (
        <span
          aria-hidden="true"
          data-testid="seat-swap-target-frame"
          className="pointer-events-none absolute -inset-[3px] z-0 rounded-[5px] border-2 border-dashed border-[var(--brass)] bg-[var(--brass)]/10"
        />
      )}

      <AnimatePresence>
        {!selected && !isNextNightActor && !isDragSwapTarget && arcHighlightTone && (
          <motion.span
            key="arc-highlight"
            aria-hidden="true"
            data-testid="seat-arc-highlight"
            initial={motionOn ? { opacity: 0, scale: 0.97 } : false}
            animate={{ opacity: 1, scale: 1 }}
            exit={{
              opacity: 0,
              scale: 0.985,
              transition: { duration: motionOn ? 0.18 : 0, ease: MOTION_EASE_IN },
            }}
            transition={{ duration: motionOn ? 0.26 : 0, ease: MOTION_EASE }}
            className={`pointer-events-none absolute -inset-[2px] z-0 rounded-[5px] border ${ARC_HIGHLIGHT_BORDER[arcHighlightTone]}`}
          />
        )}
      </AnimatePresence>

      <button
        type="button"
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={onPointerDown}
        onClick={onClick}
        aria-pressed={selected}
        data-death-state={deathState}
        title={`${player.name} · ${roleLabel}${customAlignSuffix}${deathTitleTag}${statusTitleSuffix}${manageHintSuffix}`}
        // Selection = outer container border only. Keep RoleIcon parchment disc untouched.
        className={`relative z-10 flex w-full select-none flex-col items-center gap-0.5 rounded border px-1 py-1 text-center transition active:scale-95 ${
          draggable ? 'touch-none cursor-grab active:cursor-grabbing' : ''
        } ${
          isFakeDead
            ? 'bg-[#35536B]/[0.06]'
            : isLivingCorpse
              ? 'bg-[#7A2A48]/[0.06]'
              : 'bg-[var(--bg-elevated)]/92'
        } ${
          isFocusedSeat
            ? 'shadow-[0_6px_14px_-6px_rgb(43_36_29_/_0.26)]'
            : 'shadow-xs'
        } ${
          isDragSwapTarget
            ? 'border-[var(--brass)] ring-1 ring-[var(--brass)]/45 shadow-sm'
            : selected
              ? selectionLayoutId
                ? 'border-[var(--brass)]'
                : 'border-[var(--brass)] ring-2 ring-[var(--brass)]/35'
              : managing
                ? 'border-[var(--brass)] ring-1 ring-[var(--brass)]/45 shadow-xs'
                : isFakeDead
                  ? 'border-dashed border-[#35536B]/85 hover:border-[#35536B]'
                  : isLivingCorpse
                    ? 'border-[#7A2A48]/85 ring-1 ring-[#8E3B36]/35 ring-offset-1 ring-offset-[var(--bg-elevated)] hover:border-[#8E3B36]'
                    : 'border-[var(--line)] hover:border-[var(--line-ornament)]'
        }`}
        style={{ minHeight: compactText ? 58 : 68 }}
      >
        {showSeat && (
          <span className="pointer-events-none absolute -top-1.5 -left-1.5 z-20 inline-flex size-4 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-rail)] text-[9px] font-semibold text-[var(--ink)] tabular-nums">
            {player.seatIndex + 1}
          </span>
        )}
        <span
          className={`pointer-events-none relative inline-flex items-center justify-center ${
            isTrueDead ? 'opacity-70 saturate-75' : ''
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
            dead={isTrueDead}
            size={iconSize <= 36 ? 'sm' : 'md'}
            topClass="-top-1.5"
          />
          {isFakeDead ? (
            <span className="pointer-events-none absolute -top-1.5 left-1/2 z-10 -translate-x-1/2">
              <ShroudBadge
                variant="fake-dead"
                size={iconSize <= 36 ? 'sm' : 'md'}
              />
            </span>
          ) : null}
          {isLivingCorpse ? (
            <span className="pointer-events-none absolute -top-1.5 left-1/2 z-10 -translate-x-1/2">
              <ShroudBadge
                variant="living-corpse"
                size={iconSize <= 36 ? 'sm' : 'md'}
              />
            </span>
          ) : null}
        </span>
        <span
          className={`pointer-events-none w-full truncate font-semibold leading-tight text-[var(--ink)] ${
            compactText ? 'text-[10px]' : 'text-[11px]'
          } ${isTrueDead ? 'opacity-70' : ''}`}
          style={alignmentColor ? { color: alignmentColor } : undefined}
        >
          {player.name}
        </span>
        <span
          className={`pointer-events-none w-full truncate leading-tight text-[var(--ink-muted)] ${
            compactText ? 'text-[9px]' : 'text-[10px]'
          } ${isTrueDead ? 'opacity-70' : ''}`}
          style={alignmentColor ? { color: alignmentColor } : undefined}
        >
          {roleLabel}
        </span>
        {(isFakeDead || isLivingCorpse || pillItems.length > 0) && (
          <span className="mt-0.5 flex max-w-full flex-wrap items-center justify-center gap-0.5">
            {isFakeDead ? (
              <span
                data-testid={`seat-death-badge-${player.id}`}
                data-death-state="fake-dead"
                title={
                  isEn
                    ? 'Fake Dead (Really Alive · Appears Dead)'
                    : '假死（真实存活 · 广场显死）'
                }
                style={{
                  color: SPECIAL_DEATH_STATE_COLORS['fake-dead'].text,
                  backgroundColor: SPECIAL_DEATH_STATE_COLORS['fake-dead'].bg,
                  borderColor: SPECIAL_DEATH_STATE_COLORS['fake-dead'].border,
                }}
                className="rounded border border-dashed px-1 py-px text-[8px] font-semibold leading-none"
              >
                {isEn ? '[Fake Dead]' : '[假死]'}
              </span>
            ) : null}
            {isLivingCorpse ? (
              <span
                data-testid={`seat-death-badge-${player.id}`}
                data-death-state="living-corpse"
                title={
                  isEn
                    ? 'Living Corpse (Really Dead · Appears Alive)'
                    : '活尸（真实死亡 · 广场显活）'
                }
                style={{
                  color: SPECIAL_DEATH_STATE_COLORS['living-corpse'].text,
                  backgroundColor:
                    SPECIAL_DEATH_STATE_COLORS['living-corpse'].bg,
                  borderColor:
                    SPECIAL_DEATH_STATE_COLORS['living-corpse'].border,
                }}
                className="rounded border px-1 py-px text-[8px] font-semibold leading-none"
              >
                {isEn ? '[Living Corpse]' : '[活尸]'}
              </span>
            ) : null}
            <AnimatePresence initial={false}>
              {visiblePills.map((item) => {
                const sourceTooltip = formatStatusSourcesSummary(
                  liveStatus?.statusSources?.[item.key],
                  playersById,
                  rolesById,
                  locale,
                )
                return (
                  <motion.span
                    key={item.key}
                    layout="position"
                    data-testid={`seat-status-pill-${player.id}-${item.label}`}
                    title={
                      sourceTooltip
                        ? `${item.label} · ${sourceTooltip}`
                        : item.label
                    }
                    style={item.pillStyle}
                    initial={motionOn ? { opacity: 0, scale: 0.72, y: -3 } : false}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={
                      motionOn
                        ? {
                            opacity: 0,
                            scale: 0.78,
                            transition: { duration: 0.12, ease: MOTION_EASE_IN },
                          }
                        : { opacity: 0, transition: { duration: 0 } }
                    }
                    transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    className="max-w-[3.2rem] truncate rounded border px-1 py-px text-[8px] font-medium leading-none"
                  >
                    {item.label}
                  </motion.span>
                )
              })}
            </AnimatePresence>
            {extraCount > 0 && (
              <span className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-px text-[8px] leading-none text-[var(--ink-muted)]">
                +{extraCount}
              </span>
            )}
          </span>
        )}
        {liveStatus?.hasManualOverride && onToggleManage && !managing && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-1 bottom-1 size-1.5 rounded-full bg-[var(--brass)] transition-opacity group-hover:opacity-0"
          />
        )}
      </button>

      {nightFocus !== 'all' && nightBadges.length > 0 && (
        <span className="pointer-events-none absolute -top-2.5 -right-2.5 z-25 flex flex-col items-center gap-0.5">
          {nightBadges.map((badge) => (
            <NightOrderBadge
              key={badge.key}
              kind={nightFocus}
              rank={badge.rank}
              size={
                badge.source === 'gained'
                  ? Math.max(16, Math.round(badgeSize * 0.84))
                  : badgeSize
              }
              emphasized={badge.isNext && !badge.exhausted}
              logged={badge.logged}
              exhausted={badge.exhausted}
              gained={badge.source === 'gained'}
              roleLabel={badge.roleLabel}
              withTestId={badge.source === 'main'}
            />
          ))}
        </span>
      )}

      {isNextNightActor && !isLoggedNightActor && (
        <span
          className={`pointer-events-none absolute -bottom-2.5 left-1/2 z-25 -translate-x-1/2 whitespace-nowrap rounded px-1.5 py-px text-[8px] font-medium leading-tight text-[#FBF8F0] shadow-xs ${
            nightFocus === 'first' ? 'bg-[var(--accent)]' : 'bg-[var(--crystal)]'
          }`}
        >
          {t('editor:circle.nextActor')}
        </span>
      )}

      {onToggleManage && (
        <button
          type="button"
          data-testid={`seat-circle-manage-${player.id}`}
          aria-expanded={managing}
          aria-label={t('editor:circle.managePlayerAria', { name: player.name })}
          title={
            liveStatus?.hasManualOverride
              ? t('editor:circle.managePlayerManualHint')
              : t('editor:circle.managePlayerHint')
          }
          onClick={(e) => {
            e.stopPropagation()
            onToggleManage()
          }}
          className={`absolute -right-1.5 -bottom-1.5 z-30 inline-flex size-6 items-center justify-center rounded-full border shadow-xs transition-colors touch-manipulation sm:size-5 ${
            managing
              ? 'border-[var(--brass)] bg-[var(--brass)] text-[#FBF8F0] opacity-100'
              : 'hover-reveal-actions border-[var(--line-ornament)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)] focus-visible:opacity-100'
          }`}
        >
          <svg
            aria-hidden="true"
            width="10"
            height="10"
            viewBox="0 0 16 16"
            fill="none"
          >
            <path
              d="M2.5 4.5h11M2.5 8h7.5M2.5 11.5h5.5M12 9.5v4M10 11.5h4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
      </motion.div>
      </div>
    </motion.div>
  )
}
