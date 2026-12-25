import {
  formatPhaseEnLabel,
  formatPhaseLabel,
  PLAYER_STATUS_OVERRIDES_META_KEY,
  readMatchDemonBluffs,
  resolveMatchOutcome,
  type GameEvent,
  type Match,
  type Phase,
  type PhaseKind,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { buildSeatingNarrativeArcs, formatPhaseDraftingCode, type SeatingNarrativeArcs } from '@/ui/lib/astrolabeArcs'
import { stripTextColorMarkup } from './customTextCompose'
import {
  deriveLivePlayerStatuses,
  type PlayerLiveStatus,
} from './playerStatusSync'
import {
  derivePlayerTimeline,
  gainedAbilityKey,
  type EffectivePlayer,
} from './playerTimeline'
import type { StatusColorSpec } from './statusColors'

export type ReplayPerspective = 'omniscient' | 'blind'
export type ReplaySpeed = 1 | 2 | 3 | 4
export type ReplayAspectRatio = '16:9' | '9:16'
export type ReplayVideoThemeId = 'vellum'
export type ReplayVideoFormat = 'mp4' | 'webm'
export type ReplayVideoFps = 60 | 30

export const REPLAY_SPEED_OPTIONS: readonly ReplaySpeed[] = [1, 2, 3, 4]
export const REPLAY_ASPECT_OPTIONS: readonly ReplayAspectRatio[] = ['16:9', '9:16']
export const REPLAY_FPS_OPTIONS: readonly ReplayVideoFps[] = [60, 30]

export interface ReplayFrameDiff {
  roleChangedIds: string[]
  alignmentChangedIds: string[]
  diedIds: string[]
  revivedIds: string[]
  statusChangedIds: string[]
  gainedAbilityIds: string[]
}

export interface ReplayFrame {
  stepIndex: number
  event: GameEvent | null
  phase: Phase | null
  phaseCode: string
  phaseLabel: string
  phaseEnLabel: string
  playersBefore: EffectivePlayer[]
  playersAfter: EffectivePlayer[]
  statusesBefore: Map<string, PlayerLiveStatus>
  statusesAfter: Map<string, PlayerLiveStatus>
  diff: ReplayFrameDiff
  isPhaseTransition: boolean
  narrativeArcs: SeatingNarrativeArcs | null
}

export interface ReplayPhaseAnchor {
  phaseId: string
  phaseCode: string
  label: string
  enLabel: string
  kind: PhaseKind
  firstStepIndex: number
  lastStepIndex: number
  eventCount: number
}

export interface ReplayTimeline {
  frames: ReplayFrame[]
  phaseAnchors: ReplayPhaseAnchor[]
  totalSteps: number
  customStatusColors: Map<string, StatusColorSpec>
  demonBluffRoleIds: string[]
  outcome: ReturnType<typeof resolveMatchOutcome>
}

export interface ReplayVideoExportConfig {
  aspectRatio: ReplayAspectRatio
  perspective: ReplayPerspective
  speed: ReplaySpeed
  fps?: ReplayVideoFps
  theme?: ReplayVideoThemeId
  showPhaseWeb?: boolean
  showDemonBluffs?: boolean
  showScriptAuthor?: boolean
  showOutcomeStamp?: boolean
  storytellerSignature?: string
  watermarkText?: string
  locale?: AppLocale
  openingHoldMs?: number
  phaseCutHoldMs?: number
  endingHoldMs?: number
}

export interface ReplayVideoSegment {
  kind: 'opening' | 'phase-cut' | 'step' | 'ending'
  frameIndex: number
  startMs: number
  endMs: number
  durationMs: number
  isPhaseTransition: boolean
}

export interface ReplayVideoSchedule {
  segments: ReplayVideoSegment[]
  totalDurationMs: number
  fps: number
  totalFrames: number
}

export interface ResolvedVideoFrameCursor {
  segment: ReplayVideoSegment
  frame: ReplayFrame
  totalTimeMs: number
  localTimeMs: number
  localProgress: number
  globalProgress: number
  previousFrameIndex: number
  transitionProgress: number
  scrollFloatIndex: number
}

function emptyDiff(): ReplayFrameDiff {
  return {
    roleChangedIds: [],
    alignmentChangedIds: [],
    diedIds: [],
    revivedIds: [],
    statusChangedIds: [],
    gainedAbilityIds: [],
  }
}

function createEmptyStatusMap(match: Match): Map<string, PlayerLiveStatus> {
  const map = new Map<string, PlayerLiveStatus>()
  for (const p of match.players) {
    map.set(p.id, {
      dead: false,
      conditions: [],
      customStatuses: [],
      hasManualOverride: false,
    })
  }
  return map
}

function stripStatusOverridesMeta(match: Match): Match {
  if (!match.meta || !(PLAYER_STATUS_OVERRIDES_META_KEY in match.meta)) {
    return match
  }
  const restMeta: Record<string, unknown> = { ...match.meta }
  delete restMeta[PLAYER_STATUS_OVERRIDES_META_KEY]
  return {
    ...match,
    meta: restMeta,
  }
}

function gainedKeySignature(player: EffectivePlayer): string {
  return (player.gainedAbilities ?? []).map(gainedAbilityKey).join('|')
}

function statusKeySignature(status: PlayerLiveStatus | undefined): string {
  if (!status) return ''
  return `${status.conditions.join(',')}|${status.customStatuses.join(',')}`
}

function computeFrameDiff(
  prevPlayers: readonly EffectivePlayer[],
  nextPlayers: readonly EffectivePlayer[],
  prevStatuses: ReadonlyMap<string, PlayerLiveStatus>,
  nextStatuses: ReadonlyMap<string, PlayerLiveStatus>,
): ReplayFrameDiff {
  const prevById = new Map(prevPlayers.map((p) => [p.id, p]))
  const diff = emptyDiff()

  for (const nextP of nextPlayers) {
    const prevP = prevById.get(nextP.id)
    if (prevP) {
      if (
        prevP.roleId !== nextP.roleId ||
        prevP.cognitiveOverrideRoleId !== nextP.cognitiveOverrideRoleId
      ) {
        diff.roleChangedIds.push(nextP.id)
      }
      if (
        prevP.alignment !== nextP.alignment ||
        prevP.alignmentColor !== nextP.alignmentColor
      ) {
        diff.alignmentChangedIds.push(nextP.id)
      }
      if (gainedKeySignature(prevP) !== gainedKeySignature(nextP)) {
        diff.gainedAbilityIds.push(nextP.id)
      }
    }

    const prevS = prevStatuses.get(nextP.id)
    const nextS = nextStatuses.get(nextP.id)
    const wasDead = Boolean(prevS?.dead)
    const isDead = Boolean(nextS?.dead)
    if (!wasDead && isDead) {
      diff.diedIds.push(nextP.id)
    } else if (wasDead && !isDead) {
      diff.revivedIds.push(nextP.id)
    }
    if (statusKeySignature(prevS) !== statusKeySignature(nextS)) {
      diff.statusChangedIds.push(nextP.id)
    }
  }

  return diff
}

function formatReplayPhaseNames(
  phase: Phase | null,
  locale: AppLocale,
): { code: string; label: string; enLabel: string } {
  if (!phase) {
    return {
      code: 'S',
      label: locale === 'en' ? 'Setup' : '准备阶段',
      enLabel: 'Setup',
    }
  }
  const zhLabel = formatPhaseLabel(phase.kind, phase.index)
  const enLabel = formatPhaseEnLabel(phase.kind, phase.index)
  return {
    code: formatPhaseDraftingCode(phase.kind, phase.index),
    label: locale === 'en' ? enLabel : zhLabel,
    enLabel,
  }
}

/**
 * Derive a zero-recalculation chronological frame timeline for Replay Playback & Video Export.
 *
 * Manual end-of-game status overrides (`meta.playerStatusOverrides`) are withheld from intermediate
 * steps (`0..N-1`) to prevent Night 1 spoilers and applied on the final step `N`.
 */
export function buildReplayTimeline(
  match: Match,
  options?: { locale?: AppLocale; showPhaseWeb?: boolean },
): ReplayTimeline {
  const locale = options?.locale ?? getCurrentLocale()
  const showPhaseWeb = Boolean(options?.showPhaseWeb)

  const timeline = derivePlayerTimeline(match)
  const logOnlyStatus = deriveLivePlayerStatuses(
    stripStatusOverridesMeta(match),
    timeline,
  )
  const finalStatus = deriveLivePlayerStatuses(match, timeline)

  // Merge customStatusColors so step-by-step and final manual custom tags share consistent palette colors.
  const mergedCustomStatusColors = new Map<string, StatusColorSpec>(
    logOnlyStatus.customStatusColors,
  )
  for (const [k, v] of finalStatus.customStatusColors) {
    mergedCustomStatusColors.set(k, v)
  }

  const phaseById = new Map(match.phases.map((p) => [p.id, p]))
  const orderedEvents: Array<{ event: GameEvent; phase: Phase | null }> = []
  const seenIds = new Set<string>()

  for (const phase of match.phases) {
    const phaseEvents = match.events.filter((ev) => ev.phaseId === phase.id)
    for (const event of phaseEvents) {
      seenIds.add(event.id)
      orderedEvents.push({ event, phase })
    }
  }
  for (const event of match.events) {
    if (seenIds.has(event.id)) continue
    seenIds.add(event.id)
    orderedEvents.push({
      event,
      phase: phaseById.get(event.phaseId) ?? null,
    })
  }

  const totalSteps = orderedEvents.length
  const initialPhase = match.phases[0] ?? null
  const openingPhaseNames = formatReplayPhaseNames(initialPhase, locale)
  const initialStatuses = createEmptyStatusMap(match)

  const frames: ReplayFrame[] = [
    {
      stepIndex: 0,
      event: null,
      phase: initialPhase,
      phaseCode: openingPhaseNames.code,
      phaseLabel: openingPhaseNames.label,
      phaseEnLabel: openingPhaseNames.enLabel,
      playersBefore: timeline.initialPlayers,
      playersAfter: timeline.initialPlayers,
      statusesBefore: initialStatuses,
      statusesAfter: initialStatuses,
      diff: emptyDiff(),
      isPhaseTransition: false,
      narrativeArcs: null,
    },
  ]

  let prevPhaseId: string | null = null
  const phaseEventsSoFarById = new Map<string, GameEvent[]>()

  for (let idx = 0; idx < totalSteps; idx += 1) {
    const stepIndex = idx + 1
    const { event, phase } = orderedEvents[idx]!
    const prevFrame = frames[stepIndex - 1]!

    const playersBefore =
      timeline.playersBeforeEvent.get(event.id) ?? prevFrame.playersAfter
    const nextEvent = idx + 1 < totalSteps ? orderedEvents[idx + 1]!.event : null
    const playersAfter = nextEvent
      ? (timeline.playersBeforeEvent.get(nextEvent.id) ?? timeline.latestPlayers)
      : timeline.latestPlayers

    const statusesBefore =
      logOnlyStatus.statusBeforeEvent.get(event.id) ?? prevFrame.statusesAfter
    const statusesAfter = nextEvent
      ? (logOnlyStatus.statusBeforeEvent.get(nextEvent.id) ??
        logOnlyStatus.byPlayerId)
      : finalStatus.byPlayerId

    const currentPhaseEvents = phaseEventsSoFarById.get(event.phaseId) ?? []
    currentPhaseEvents.push(event)
    phaseEventsSoFarById.set(event.phaseId, currentPhaseEvents)

    const prefixEvents = orderedEvents.slice(0, stepIndex).map((item) => item.event)
    const narrativeArcs = buildSeatingNarrativeArcs({
      phaseEvents: currentPhaseEvents,
      allEvents: prefixEvents,
      activeEventId: event.id,
      showPhaseWeb,
      players: playersAfter,
      roles: match.script.roles,
    })

    const isPhaseTransition = stepIndex === 1 || prevPhaseId !== event.phaseId
    prevPhaseId = event.phaseId

    const phaseNames = formatReplayPhaseNames(phase, locale)
    const diff = computeFrameDiff(
      prevFrame.playersAfter,
      playersAfter,
      prevFrame.statusesAfter,
      statusesAfter,
    )

    frames.push({
      stepIndex,
      event,
      phase,
      phaseCode: phaseNames.code,
      phaseLabel: phaseNames.label,
      phaseEnLabel: phaseNames.enLabel,
      playersBefore,
      playersAfter,
      statusesBefore,
      statusesAfter,
      diff,
      isPhaseTransition,
      narrativeArcs,
    })
  }

  // Build chronological phase jump anchors so every phase maps cleanly to a step index.
  const phaseAnchors: ReplayPhaseAnchor[] = []
  let lastKnownStep = 0
  for (const phase of match.phases) {
    const matchingFrames = frames.filter(
      (f) => f.stepIndex > 0 && f.phase?.id === phase.id,
    )
    const names = formatReplayPhaseNames(phase, locale)
    if (matchingFrames.length > 0) {
      const firstStepIndex = matchingFrames[0]!.stepIndex
      const lastStepIndex = matchingFrames[matchingFrames.length - 1]!.stepIndex
      lastKnownStep = lastStepIndex
      phaseAnchors.push({
        phaseId: phase.id,
        phaseCode: names.code,
        label: names.label,
        enLabel: names.enLabel,
        kind: phase.kind,
        firstStepIndex,
        lastStepIndex,
        eventCount: matchingFrames.length,
      })
    } else {
      phaseAnchors.push({
        phaseId: phase.id,
        phaseCode: names.code,
        label: names.label,
        enLabel: names.enLabel,
        kind: phase.kind,
        firstStepIndex: lastKnownStep,
        lastStepIndex: lastKnownStep,
        eventCount: 0,
      })
    }
  }

  return {
    frames,
    phaseAnchors,
    totalSteps,
    customStatusColors: mergedCustomStatusColors,
    demonBluffRoleIds: readMatchDemonBluffs(match),
    outcome: resolveMatchOutcome(match),
  }
}

/**
 * Strip roles, cognitive overrides, alignments, and gained abilities for spoiler-free blind playback.
 * Preserves seat indices, player IDs, and names cleanly without mutating original objects.
 */
export function maskPlayersForBlindReplay(
  players: readonly EffectivePlayer[],
): EffectivePlayer[] {
  return players.map((p) => ({
    ...p,
    roleId: undefined,
    cognitiveOverrideRoleId: undefined,
    alignment: undefined,
    alignmentColor: undefined,
    gainedAbilities: undefined,
    claimedRoles: undefined,
  }))
}

/** Clamp step delta safely within `[0, totalSteps]`. */
export function stepReplayIndex(
  current: number,
  delta: number,
  totalSteps: number,
): number {
  const maxStep = Math.max(0, totalSteps)
  return Math.max(0, Math.min(maxStep, Math.round(current + delta)))
}

/** Resolve target step index when jumping to a phase anchor. */
export function jumpToPhaseStep(
  timeline: ReplayTimeline,
  phaseId: string,
): number {
  const anchor = timeline.phaseAnchors.find((a) => a.phaseId === phaseId)
  if (!anchor) return 0
  return Math.max(0, Math.min(timeline.totalSteps, anchor.firstStepIndex))
}

/**
 * Measure human-readable character length after expanding `@#playerId` / `@roleId` tokens
 * so long UUIDs do not inflate replay step duration.
 */
export function measureReplayReadableTextLength(frame: ReplayFrame): number {
  const raw = frame.event?.text
  if (!raw) return 0
  const nameById = new Map(frame.playersBefore.map((p) => [p.id, p.name]))
  const plain = stripTextColorMarkup(raw)
  return plain
    .replace(/@#([A-Za-z0-9_-]+)/g, (_, pid: string) => nameById.get(pid) ?? '玩家')
    .replace(/@([A-Za-z0-9_-]+)/g, '角色')
    .replace(/\s+/g, ' ')
    .trim().length
}

/**
 * Compute per-step dwell duration in milliseconds scaled by playback speed
 * and expanded readable text length.
 */
export function computeReplayStepDurationMs(
  frame: ReplayFrame,
  speed: ReplaySpeed = 1,
): number {
  const safeSpeed = speed > 0 ? speed : 1
  if (!frame.event) {
    return Math.round(Math.max(480, 1920 / safeSpeed))
  }
  const readableLen = measureReplayReadableTextLength(frame)
  const textBonus = Math.min(1170, Math.max(0, readableLen - 12) * 40)
  const phaseBreath = frame.isPhaseTransition ? 315 : 0
  const raw = (1620 + textBonus + phaseBreath) / safeSpeed
  return Math.max(360, Math.min(4725, Math.round(raw)))
}

export function easeOutExpo(t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  return 1 - Math.pow(2, -10 * t)
}

export function easeOutCubic(t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const inv = 1 - t
  return 1 - inv * inv * inv
}

/** Build the deterministic 60fps/30fps video segment schedule for playback & MP4/WebM export. */
export function buildReplayVideoSchedule(
  timeline: ReplayTimeline,
  config: ReplayVideoExportConfig,
): ReplayVideoSchedule {
  const safeSpeed = config.speed > 0 ? config.speed : 1
  const fps = Math.max(15, Math.min(60, Math.round(config.fps ?? 60)))
  const openingHoldMs =
    config.openingHoldMs !== undefined
      ? Math.max(200, config.openingHoldMs)
      : Math.round(Math.max(480, 1920 / safeSpeed))
  const phaseCutMs =
    config.phaseCutHoldMs !== undefined && config.phaseCutHoldMs > 0
      ? Math.round(Math.max(140, Math.min(600, config.phaseCutHoldMs / safeSpeed)))
      : 0
  const endingHoldMs =
    config.showOutcomeStamp === false
      ? Math.max(0, config.endingHoldMs ?? 0)
      : config.endingHoldMs !== undefined
        ? Math.max(240, config.endingHoldMs)
        : Math.round(Math.max(660, 2650 / safeSpeed))

  const segments: ReplayVideoSegment[] = []
  let cursorMs = 0

  segments.push({
    kind: 'opening',
    frameIndex: 0,
    startMs: cursorMs,
    endMs: cursorMs + openingHoldMs,
    durationMs: openingHoldMs,
    isPhaseTransition: false,
  })
  cursorMs += openingHoldMs

  for (let i = 1; i < timeline.frames.length; i += 1) {
    const frame = timeline.frames[i]!
    if (frame.isPhaseTransition && phaseCutMs > 0) {
      segments.push({
        kind: 'phase-cut',
        frameIndex: i,
        startMs: cursorMs,
        endMs: cursorMs + phaseCutMs,
        durationMs: phaseCutMs,
        isPhaseTransition: true,
      })
      cursorMs += phaseCutMs
    }
    const durationMs = computeReplayStepDurationMs(frame, safeSpeed)
    segments.push({
      kind: 'step',
      frameIndex: i,
      startMs: cursorMs,
      endMs: cursorMs + durationMs,
      durationMs,
      isPhaseTransition: frame.isPhaseTransition,
    })
    cursorMs += durationMs
  }

  if (endingHoldMs > 0) {
    const lastIdx = Math.max(0, timeline.frames.length - 1)
    segments.push({
      kind: 'ending',
      frameIndex: lastIdx,
      startMs: cursorMs,
      endMs: cursorMs + endingHoldMs,
      durationMs: endingHoldMs,
      isPhaseTransition: false,
    })
    cursorMs += endingHoldMs
  }

  const totalDurationMs = Math.max(openingHoldMs, cursorMs)
  const totalFrames = Math.max(1, Math.ceil((totalDurationMs / 1000) * fps))

  return {
    segments,
    totalDurationMs,
    fps,
    totalFrames,
  }
}

/** Resolve exact start timestamp (ms) for jumping directly to `stepIndex`. */
export function findSegmentStartMsForStep(
  schedule: ReplayVideoSchedule,
  stepIndex: number,
): number {
  if (stepIndex <= 0) return 0
  const stepSeg = schedule.segments.find(
    (seg) => seg.kind === 'step' && seg.frameIndex === stepIndex,
  )
  if (stepSeg) return stepSeg.startMs
  return schedule.totalDurationMs
}

/** Resolve exact segment, frame, continuous scroll index, and normalized `[0..1]` progresses at `timeMs`. */
export function resolveFrameAtTimeMs(
  timeline: ReplayTimeline,
  schedule: ReplayVideoSchedule,
  timeMs: number,
): ResolvedVideoFrameCursor {
  const clampedTime = Math.max(0, Math.min(schedule.totalDurationMs, timeMs))
  const globalProgress =
    schedule.totalDurationMs > 0
      ? clampedTime / schedule.totalDurationMs
      : 1

  let chosen = schedule.segments[schedule.segments.length - 1]!
  for (const seg of schedule.segments) {
    if (clampedTime < seg.endMs) {
      chosen = seg
      break
    }
  }

  const localTimeMs = Math.max(0, clampedTime - chosen.startMs)
  const localProgress =
    chosen.durationMs > 0
      ? Math.max(0, Math.min(1, localTimeMs / chosen.durationMs))
      : 1
  const frame =
    timeline.frames[chosen.frameIndex] ?? timeline.frames[0]!
  const previousFrameIndex = Math.max(0, chosen.frameIndex - 1)
  const glideMs = Math.min(340, Math.max(140, chosen.durationMs * 0.5))
  const stepGlide = easeOutCubic(Math.min(1, localTimeMs / glideMs))
  const transitionProgress = chosen.kind === 'step' ? stepGlide : 1

  let scrollFloatIndex = chosen.frameIndex
  if (chosen.kind === 'opening') {
    scrollFloatIndex = 0
  } else if (chosen.kind === 'phase-cut') {
    scrollFloatIndex = previousFrameIndex
  } else if (chosen.kind === 'step') {
    scrollFloatIndex = previousFrameIndex + stepGlide
  }

  return {
    segment: chosen,
    frame,
    totalTimeMs: clampedTime,
    localTimeMs,
    localProgress,
    globalProgress,
    previousFrameIndex,
    transitionProgress,
    scrollFloatIndex,
  }
}
