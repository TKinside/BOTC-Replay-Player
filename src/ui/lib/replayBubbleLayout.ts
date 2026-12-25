import type { GameEvent, Player, RoleDef } from '@/domain'
import { parseLogText, stripTextColorMarkup } from '@/lib/customTextCompose'
import {
  measureReplayReadableTextLength,
  type ReplayFrame,
  type ReplayVideoSegment,
} from '@/lib/replayPlayback'

export type ReplayBubbleMode = 'none' | 'seat-anchored' | 'centered'
export type ReplayBubblePointerSide = 'top' | 'right' | 'bottom' | 'left'

export interface ReplayBubbleLayout {
  mode: ReplayBubbleMode
  kind: 'none' | 'event' | 'ending'
  anchorPlayerId: string | null
  seatAngleRad: number | null
  pointerSide: ReplayBubblePointerSide | null
  pointerOffsetPct: number
  offsetXRatio: number
  offsetYRatio: number
  maxWidthRatio: number
}

export interface ReplayBubbleLayoutOptions {
  innerSafeRatio?: number
  maxWidthRatio?: number
  centeredMaxWidthRatio?: number
  estHalfHeightRatio?: number
}

export const REPLAY_BUBBLE_LONG_TEXT_THRESHOLD = 48

function clamp(min: number, max: number, value: number): number {
  return Math.max(min, Math.min(max, value))
}

function dedupeValidIds(
  ids: readonly string[] | undefined,
  validIds: ReadonlySet<string>,
): string[] {
  if (!ids || ids.length === 0) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const id of ids) {
    if (!validIds.has(id) || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

/**
 * Determine the single player seat a replay event bubble should anchor to,
 * or `null` when the log is unowned, storyteller/system-scoped, or multi-actor.
 */
export function resolveBubbleAnchorPlayerId(
  event: GameEvent,
  players: readonly Player[],
  roles: readonly RoleDef[],
): string | null {
  if (players.length === 0) return null
  const validIds = new Set(players.map((p) => p.id))

  const actors = dedupeValidIds(event.actorPlayerIds, validIds)
  if (actors.length === 1) return actors[0]!
  if (actors.length > 1) return null

  const targets = dedupeValidIds(event.targetPlayerIds, validIds)
  if (targets.length === 1) return targets[0]!
  if (targets.length > 1) return null

  const rawText = stripTextColorMarkup(event.text ?? '')
  if (!rawText.trim()) return null

  const segments = parseLogText(rawText, { players, roles })
  for (const seg of segments) {
    if (seg.kind === 'player') {
      return validIds.has(seg.player.id) ? seg.player.id : null
    }
    if (seg.kind === 'text') {
      if (seg.value.trim().length > 0) return null
      continue
    }
    return null
  }
  return null
}

/**
 * Solve the maximum radial distance `t` in `[0, maxShift]` along unit direction `(ux, uy)`
 * such that all 4 corners `(t*ux ± halfW, t*uy ± halfH)` stay within circle radius `innerSafeR`.
 */
export function computeRadialSafeShift(
  ux: number,
  uy: number,
  halfW: number,
  halfH: number,
  innerSafeR: number,
  maxShift = 0.14,
): number {
  if (innerSafeR <= 0 || maxShift <= 0) return 0
  const maxCornerR = (t: number) => {
    const cx = t * ux
    const cy = t * uy
    return Math.max(
      Math.hypot(cx - halfW, cy - halfH),
      Math.hypot(cx + halfW, cy - halfH),
      Math.hypot(cx - halfW, cy + halfH),
      Math.hypot(cx + halfW, cy + halfH),
    )
  }

  if (maxCornerR(0) > innerSafeR) return 0
  if (maxCornerR(maxShift) <= innerSafeR) return maxShift

  // maxCornerR(t) is strictly convex / monotone on t >= 0, so binary search converges cleanly.
  let lo = 0
  let hi = maxShift
  for (let i = 0; i < 20; i += 1) {
    const mid = (lo + hi) / 2
    if (maxCornerR(mid) <= innerSafeR) {
      lo = mid
    } else {
      hi = mid
    }
  }
  return lo
}

function emptyLayout(
  mode: ReplayBubbleMode,
  kind: ReplayBubbleLayout['kind'],
  maxWidthRatio: number,
): ReplayBubbleLayout {
  return {
    mode,
    kind,
    anchorPlayerId: null,
    seatAngleRad: null,
    pointerSide: null,
    pointerOffsetPct: 50,
    offsetXRatio: 0,
    offsetYRatio: 0,
    maxWidthRatio,
  }
}

/**
 * Compute pure, zero-DOM spatial layout for the in-table replay bubble shared by
 * both the interactive React stage (`ReplayTableBubble`) and Canvas 2D MP4/WebM export.
 */
export function resolveReplayBubbleLayout({
  frame,
  segmentKind,
  players,
  roles,
  options,
}: {
  frame: ReplayFrame
  segmentKind: ReplayVideoSegment['kind']
  players: readonly Player[]
  roles: readonly RoleDef[]
  options?: ReplayBubbleLayoutOptions
}): ReplayBubbleLayout {
  const centeredMaxW = options?.centeredMaxWidthRatio ?? 0.54

  if (segmentKind === 'opening' || segmentKind === 'phase-cut') {
    return emptyLayout('none', 'none', centeredMaxW)
  }

  if (segmentKind === 'ending') {
    return emptyLayout('centered', 'ending', centeredMaxW)
  }

  if (!frame.event) {
    return emptyLayout('none', 'none', centeredMaxW)
  }

  const anchorPlayerId = resolveBubbleAnchorPlayerId(frame.event, players, roles)
  if (!anchorPlayerId) {
    return emptyLayout('centered', 'event', centeredMaxW)
  }

  const sorted = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const seatIdx = sorted.findIndex((p) => p.id === anchorPlayerId)
  if (seatIdx < 0) {
    return emptyLayout('centered', 'event', centeredMaxW)
  }

  const n = Math.max(sorted.length, 1)
  const seatAngleRad = (Math.PI * 2 * seatIdx) / n - Math.PI / 2
  const ux = Math.cos(seatAngleRad)
  const uy = Math.sin(seatAngleRad)

  const pointerSide: ReplayBubblePointerSide =
    Math.abs(ux) >= Math.abs(uy)
      ? ux >= 0
        ? 'right'
        : 'left'
      : uy >= 0
        ? 'bottom'
        : 'top'

  const pointerOffsetPct = Number(
    (pointerSide === 'top' || pointerSide === 'bottom'
      ? clamp(24, 76, 50 + ux * 28)
      : clamp(24, 76, 50 + uy * 28)
    ).toFixed(2),
  )

  const readableLen = measureReplayReadableTextLength(frame)
  const hasImages = Boolean(frame.event.images && frame.event.images.length > 0)

  if (hasImages || readableLen > REPLAY_BUBBLE_LONG_TEXT_THRESHOLD) {
    return {
      mode: 'centered',
      kind: 'event',
      anchorPlayerId,
      seatAngleRad,
      pointerSide,
      pointerOffsetPct,
      offsetXRatio: 0,
      offsetYRatio: 0,
      maxWidthRatio: centeredMaxW,
    }
  }

  const maxWidthRatio =
    options?.maxWidthRatio ?? (n <= 8 ? 0.44 : n <= 12 ? 0.42 : 0.4)
  const innerSafeRatio = options?.innerSafeRatio ?? (n <= 12 ? 0.295 : 0.305)
  const estHalfHeightRatio = options?.estHalfHeightRatio ?? 0.105
  const shift = computeRadialSafeShift(
    ux,
    uy,
    maxWidthRatio / 2,
    estHalfHeightRatio,
    innerSafeRatio,
    0.135,
  )

  return {
    mode: 'seat-anchored',
    kind: 'event',
    anchorPlayerId,
    seatAngleRad,
    pointerSide,
    pointerOffsetPct,
    offsetXRatio: Number((ux * shift).toFixed(4)),
    offsetYRatio: Number((uy * shift).toFixed(4)),
    maxWidthRatio,
  }
}
