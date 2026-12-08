import type { Match, Phase } from '@/domain'
import { parseLogText } from '@/lib/customTextCompose'
import {
  computeTableNightOrderRanks,
  type NightOrderKind,
} from '@/lib/nightOrder'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'

export interface NightGuidedActorItem {
  player: EffectivePlayer
  rank: number
  logged: boolean
  skipped: boolean
  dead: boolean
  isNext: boolean
}

export interface NightGuidedProgress {
  nightKind: NightOrderKind
  actors: NightGuidedActorItem[]
  loggedCount: number
  totalAliveCount: number
  nextActor: NightGuidedActorItem | null
  allAliveDone: boolean
}

/** Resolve which Night-Order mode (`first` / `other`) corresponds to `phase`, or `null` outside night phases. */
export function resolveNightKindForPhase(
  phase: Pick<Phase, 'kind' | 'index'> | undefined,
): NightOrderKind | null {
  if (!phase || phase.kind !== 'night') return null
  return phase.index <= 1 ? 'first' : 'other'
}

/**
 * Collect player IDs that already have at least one log event authored as actor
 * in `phaseId` (via `actorPlayerIds` or leading `@#playerId` mention in text).
 */
export function collectLoggedPlayerIdsInPhase(
  match: Match,
  phaseId: string,
  players?: readonly EffectivePlayer[],
): Set<string> {
  const logged = new Set<string>()
  const roles = match.script.roles
  const phasePlayers = players ?? match.players
  for (const event of match.events) {
    if (event.phaseId !== phaseId) continue
    if (event.actorPlayerIds && event.actorPlayerIds.length > 0) {
      for (const pid of event.actorPlayerIds) {
        if (pid) logged.add(pid)
      }
      continue
    }
    if (event.text) {
      const segments = parseLogText(event.text, {
        roles,
        players: phasePlayers,
      })
      for (const seg of segments) {
        if (seg.kind === 'text' && !seg.value.trim()) continue
        if (seg.kind === 'player') {
          logged.add(seg.player.id)
        }
        break
      }
    }
  }
  return logged
}

/**
 * Compute per-actor Night-Order completion & next-actor pointer for `phase`.
 */
export function computeNightGuidedProgress(input: {
  match: Match
  phase: Phase | undefined
  players: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  skippedPlayerIds?: ReadonlySet<string>
  extraLoggedPlayerIds?: ReadonlySet<string>
}): NightGuidedProgress | null {
  const nightKind = resolveNightKindForPhase(input.phase)
  if (!nightKind || !input.phase) return null

  const nightOrder = computeTableNightOrderRanks(
    input.players,
    input.match.script.roles,
    input.match.script.meta,
  )

  const ranked = input.players
    .map((player) => {
      const info = nightOrder.byPlayerId.get(player.id)
      const rank =
        nightKind === 'first' ? info?.firstNightRank : info?.otherNightRank
      return rank !== undefined ? { player, rank } : null
    })
    .filter(
      (item): item is { player: EffectivePlayer; rank: number } =>
        item !== null,
    )
    .sort(
      (a, b) => a.rank - b.rank || a.player.seatIndex - b.player.seatIndex,
    )

  const loggedSet = collectLoggedPlayerIdsInPhase(
    input.match,
    input.phase.id,
    input.players,
  )
  if (input.extraLoggedPlayerIds) {
    for (const id of input.extraLoggedPlayerIds) loggedSet.add(id)
  }

  let nextActorId: string | null = null
  let totalAliveCount = 0
  let loggedCount = 0

  const prelim = ranked.map(({ player, rank }) => {
    const dead = Boolean(input.liveStatusSync?.byPlayerId.get(player.id)?.dead)
    const logged = loggedSet.has(player.id)
    const skipped = Boolean(input.skippedPlayerIds?.has(player.id))
    if (!dead) {
      totalAliveCount += 1
      if (logged) loggedCount += 1
      if (nextActorId === null && !logged && !skipped) {
        nextActorId = player.id
      }
    }
    return {
      player,
      rank,
      logged,
      skipped,
      dead,
      isNext: false,
    }
  })

  const actors = prelim.map((item) => ({
    ...item,
    isNext: item.player.id === nextActorId,
  }))
  const nextActor = actors.find((a) => a.isNext) ?? null

  return {
    nightKind,
    actors,
    loggedCount,
    totalAliveCount,
    nextActor,
    allAliveDone: actors.length > 0 && nextActor === null,
  }
}
