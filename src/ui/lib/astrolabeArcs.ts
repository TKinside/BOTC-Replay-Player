import type { GameEvent, PhaseKind, Player, RoleDef } from '@/domain'
import { parseLogText, stripTextColorMarkup } from '@/lib/customTextCompose'

export type AstrolabeArcTone = 'carmine' | 'crystal' | 'brass'

export interface AstrolabeArcRelation {
  key: string
  eventId: string
  fromPlayerId: string
  toPlayerId: string
  tone: AstrolabeArcTone
}

export interface AstrolabeEventFocus {
  eventId: string
  arcs: AstrolabeArcRelation[]
  involvedPlayerIds: string[]
  tone: AstrolabeArcTone
}

export interface AstrolabeArcGeometry extends AstrolabeArcRelation {
  pathD: string
  startX: number
  startY: number
  cpX: number
  cpY: number
  endX: number
  endY: number
  arrowD: string
  emphasized: boolean
}

export interface SeatingNarrativeArcs {
  arcs: readonly AstrolabeArcRelation[]
  activeEventId: string | null
  involvedPlayerIds: ReadonlySet<string>
  activeTone: AstrolabeArcTone | null
}

export const ASTROLABE_ARC_HEX: Record<AstrolabeArcTone, string> = {
  carmine: '#8E3B36',
  crystal: '#35536B',
  brass: '#9C7A3C',
}

const CARMINE_TYPES = new Set([
  'death',
  'execution',
  'nomination',
  'poison',
  'drunk',
])
const CRYSTAL_TYPES = new Set(['info', 'protect', 'revive'])

const CARMINE_TEXT_RE =
  /死亡|被杀|击杀|杀害|处决|提名|中毒|醉酒|疯狂|killed|died|executed|nominated|poisoned|drunk|mad\b/i
const CRYSTAL_TEXT_RE =
  /得知|查验|保护|复活|安全|learned|saw|checked|protected|revived|safe/i

const MAX_ARCS_PER_EVENT = 6
const MAX_FALLBACK_MENTIONS = 6
const VIEWBOX_CENTER = 400
const CRYSTAL_CLEAR_RADIUS = 168
const DIAMETER_MIDPOINT_THRESHOLD = 155

/** Format compact 1px copperplate drafting stamp code (`S`, `N1`, `D1`). */
export function formatPhaseDraftingCode(kind: PhaseKind, index: number): string {
  if (kind === 'setup') return 'S'
  if (kind === 'night') return `N${index}`
  if (kind === 'day') return `D${index}`
  return 'E'
}

/** Classify a log event into the locked 3-ink mineral palette. */
export function classifyAstrolabeArcTone(event: GameEvent): AstrolabeArcTone {
  if (CARMINE_TYPES.has(event.typeId)) return 'carmine'
  if (CRYSTAL_TYPES.has(event.typeId)) return 'crystal'

  const plain = stripTextColorMarkup(event.text ?? '')
  if (CARMINE_TEXT_RE.test(plain)) return 'carmine'
  if (CRYSTAL_TEXT_RE.test(plain)) return 'crystal'
  return 'brass'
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

function extractOrderedPlayerMentions(
  text: string,
  players: readonly Player[],
  roles: readonly RoleDef[],
): string[] {
  if (!text.trim()) return []
  const segments = parseLogText(text, { players, roles })
  const out: string[] = []
  const seen = new Set<string>()
  for (const seg of segments) {
    if (seg.kind !== 'player') continue
    const pid = seg.player.id
    if (seen.has(pid)) continue
    seen.add(pid)
    out.push(pid)
  }
  return out
}

/** Extract actor->target astrolabe arcs and involved seats for a single log entry. */
export function extractEventAstrolabeFocus(
  event: GameEvent,
  players: readonly Player[],
  roles: readonly RoleDef[],
): AstrolabeEventFocus {
  const validIds = new Set(players.map((p) => p.id))
  const tone = classifyAstrolabeArcTone(event)

  let actors = dedupeValidIds(event.actorPlayerIds, validIds)
  let targets = dedupeValidIds(event.targetPlayerIds, validIds)
  const hasEffectivePair = targets.some((tid) =>
    actors.some((aid) => aid !== tid),
  )

  if ((actors.length === 0 || !hasEffectivePair) && event.text) {
    const mentions = extractOrderedPlayerMentions(event.text, players, roles)
    if (mentions.length <= MAX_FALLBACK_MENTIONS) {
      if (actors.length > 0 && !hasEffectivePair) {
        const actorSet = new Set(actors)
        const extraTargets = mentions.filter((id) => !actorSet.has(id))
        if (extraTargets.length > 0) {
          targets = extraTargets
        }
      } else if (actors.length === 0 && targets.length === 0) {
        if (mentions.length >= 2) {
          actors = [mentions[0]]
          targets = mentions.slice(1)
        } else if (mentions.length === 1) {
          actors = [mentions[0]]
        }
      }
    }
  }

  const arcs: AstrolabeArcRelation[] = []
  const seenPair = new Set<string>()
  for (const fromPlayerId of actors) {
    for (const toPlayerId of targets) {
      if (fromPlayerId === toPlayerId) continue
      const pairKey = `${fromPlayerId}->${toPlayerId}`
      if (seenPair.has(pairKey)) continue
      seenPair.add(pairKey)
      arcs.push({
        key: `${event.id}:${pairKey}`,
        eventId: event.id,
        fromPlayerId,
        toPlayerId,
        tone,
      })
      if (arcs.length >= MAX_ARCS_PER_EVENT) break
    }
    if (arcs.length >= MAX_ARCS_PER_EVENT) break
  }

  const involvedSet = new Set<string>([...actors, ...targets])
  return {
    eventId: event.id,
    arcs,
    involvedPlayerIds: [...involvedSet],
    tone,
  }
}

/** Aggregate round-table astrolabe arcs from active hover/pin and optional phase-web mode. */
export function buildSeatingNarrativeArcs({
  phaseEvents,
  allEvents,
  activeEventId,
  showPhaseWeb,
  players,
  roles,
}: {
  phaseEvents: readonly GameEvent[]
  allEvents?: readonly GameEvent[]
  activeEventId: string | null
  showPhaseWeb: boolean
  players: readonly Player[]
  roles: readonly RoleDef[]
}): SeatingNarrativeArcs | null {
  if (!activeEventId && !showPhaseWeb) return null

  const arcs: AstrolabeArcRelation[] = []
  const addedKeys = new Set<string>()
  let activeFocus: AstrolabeEventFocus | null = null

  if (showPhaseWeb) {
    for (const ev of phaseEvents) {
      const focus = extractEventAstrolabeFocus(ev, players, roles)
      if (ev.id === activeEventId) activeFocus = focus
      for (const arc of focus.arcs) {
        if (addedKeys.has(arc.key)) continue
        addedKeys.add(arc.key)
        arcs.push(arc)
      }
    }
  }

  if (activeEventId && !activeFocus) {
    const source = allEvents ?? phaseEvents
    const targetEvent = source.find((ev) => ev.id === activeEventId)
    if (targetEvent) {
      activeFocus = extractEventAstrolabeFocus(targetEvent, players, roles)
      for (const arc of activeFocus.arcs) {
        if (addedKeys.has(arc.key)) continue
        addedKeys.add(arc.key)
        arcs.push(arc)
      }
    }
  }

  const involvedPlayerIds = new Set<string>(
    activeFocus ? activeFocus.involvedPlayerIds : [],
  )
  if (!activeFocus && showPhaseWeb) {
    for (const arc of arcs) {
      involvedPlayerIds.add(arc.fromPlayerId)
      involvedPlayerIds.add(arc.toPlayerId)
    }
  }

  if (arcs.length === 0 && involvedPlayerIds.size === 0) return null
  return {
    arcs,
    activeEventId,
    involvedPlayerIds,
    activeTone: activeFocus ? activeFocus.tone : null,
  }
}

function roundCoord(value: number): number {
  return Math.round(value * 10) / 10
}

function computeControlPoint(
  p0: { x: number; y: number },
  p2: { x: number; y: number },
  nx: number,
  ny: number,
  pairOccurIndex: number,
  fromIdx: number,
  toIdx: number,
): { x: number; y: number } {
  const mx = (p0.x + p2.x) / 2
  const my = (p0.y + p2.y) / 2
  const dxMC = mx - VIEWBOX_CENTER
  const dyMC = my - VIEWBOX_CENTER
  const distMC = Math.hypot(dxMC, dyMC)

  if (distMC < DIAMETER_MIDPOINT_THRESHOLD) {
    let dirX = nx
    let dirY = ny
    if (distMC >= 12) {
      const dot = dxMC * nx + dyMC * ny
      const sign = dot >= 0 ? 1 : -1
      dirX = nx * sign
      dirY = ny * sign
    } else if (fromIdx > toIdx) {
      dirX = -nx
      dirY = -ny
    }
    const flip = pairOccurIndex % 2 === 1 ? -1 : 1
    const tier = Math.floor((pairOccurIndex + 1) / 2)
    const apexRadius = 182 + tier * 26
    const apexX = VIEWBOX_CENTER + dirX * flip * apexRadius
    const apexY = VIEWBOX_CENTER + dirY * flip * apexRadius
    return { x: 2 * apexX - mx, y: 2 * apexY - my }
  }

  const stackOffset =
    pairOccurIndex === 0
      ? 0
      : (pairOccurIndex % 2 === 1 ? 1 : -1) *
        Math.ceil(pairOccurIndex / 2) *
        24
  let p1x = mx + (VIEWBOX_CENTER - mx) * 0.24 + nx * stackOffset
  let p1y = my + (VIEWBOX_CENTER - my) * 0.24 + ny * stackOffset

  const apexX = (mx + p1x) / 2
  const apexY = (my + p1y) / 2
  const adx = apexX - VIEWBOX_CENTER
  const ady = apexY - VIEWBOX_CENTER
  const apexDist = Math.hypot(adx, ady)
  if (apexDist > 0 && apexDist < CRYSTAL_CLEAR_RADIUS) {
    const safeX = VIEWBOX_CENTER + (adx / apexDist) * CRYSTAL_CLEAR_RADIUS
    const safeY = VIEWBOX_CENTER + (ady / apexDist) * CRYSTAL_CLEAR_RADIUS
    p1x = 2 * safeX - mx
    p1y = 2 * safeY - my
  }

  return { x: p1x, y: p1y }
}

/**
 * Convert astrolabe arc relations into 800x800 SVG Quadratic Bezier geometries
 * aligned with SeatingCircle's clockwise seat positions and avoiding the central crystal ball.
 */
export function buildAstrolabeArcGeometries(
  arcs: readonly AstrolabeArcRelation[],
  players: readonly Player[],
  radiusPct: number,
  activeEventId: string | null,
): AstrolabeArcGeometry[] {
  if (arcs.length === 0 || players.length < 2) return []

  const sorted = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const n = sorted.length
  const radiusPx = radiusPct * 8
  const posById = new Map<string, { x: number; y: number; index: number }>()

  for (let i = 0; i < n; i += 1) {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2
    posById.set(sorted[i].id, {
      x: VIEWBOX_CENTER + radiusPx * Math.cos(angle),
      y: VIEWBOX_CENTER + radiusPx * Math.sin(angle),
      index: i,
    })
  }

  const pairCounts = new Map<string, number>()
  const out: AstrolabeArcGeometry[] = []

  for (const arc of arcs) {
    const p0 = posById.get(arc.fromPlayerId)
    const p2 = posById.get(arc.toPlayerId)
    if (!p0 || !p2) continue

    const dx = p2.x - p0.x
    const dy = p2.y - p0.y
    const chordLen = Math.hypot(dx, dy)
    if (chordLen < 8) continue

    const pairId =
      arc.fromPlayerId < arc.toPlayerId
        ? `${arc.fromPlayerId}::${arc.toPlayerId}`
        : `${arc.toPlayerId}::${arc.fromPlayerId}`
    const occurIdx = pairCounts.get(pairId) ?? 0
    pairCounts.set(pairId, occurIdx + 1)

    const nx = -dy / chordLen
    const ny = dx / chordLen
    const p1 = computeControlPoint(p0, p2, nx, ny, occurIdx, p0.index, p2.index)

    const trimBase = n <= 6 ? 72 : n <= 10 ? 62 : 52
    const trim = Math.min(trimBase, chordLen * 0.34)
    const sDx = p1.x - p0.x
    const sDy = p1.y - p0.y
    const sLen = Math.hypot(sDx, sDy) || 1
    const startX = roundCoord(p0.x + (sDx / sLen) * trim)
    const startY = roundCoord(p0.y + (sDy / sLen) * trim)

    const eDx = p2.x - p1.x
    const eDy = p2.y - p1.y
    const eLen = Math.hypot(eDx, eDy) || 1
    const ux = eDx / eLen
    const uy = eDy / eLen
    const endX = roundCoord(p2.x - ux * trim)
    const endY = roundCoord(p2.y - uy * trim)

    const cpx = roundCoord(p1.x)
    const cpy = roundCoord(p1.y)
    const pathD = `M ${startX} ${startY} Q ${cpx} ${cpy} ${endX} ${endY}`

    const wingLen = 12
    const wingAngle = (26 * Math.PI) / 180
    const cosA = Math.cos(wingAngle)
    const sinA = Math.sin(wingAngle)
    const wx1 = roundCoord(endX - wingLen * (ux * cosA - uy * sinA))
    const wy1 = roundCoord(endY - wingLen * (ux * sinA + uy * cosA))
    const wx2 = roundCoord(endX - wingLen * (ux * cosA + uy * sinA))
    const wy2 = roundCoord(endY - wingLen * (-ux * sinA + uy * cosA))
    const arrowD = `M ${wx1} ${wy1} L ${endX} ${endY} L ${wx2} ${wy2}`

    out.push({
      ...arc,
      pathD,
      startX,
      startY,
      cpX: cpx,
      cpY: cpy,
      endX,
      endY,
      arrowD,
      emphasized: activeEventId === arc.eventId,
    })
  }

  return out
}
