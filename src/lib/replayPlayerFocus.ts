/**
 * Pure helpers to determine whether a replay log event involves a given player
 * (via structured actor/target IDs, `@#playerId` tokens, or `#PlayerName` mentions).
 *
 * Pure TypeScript module — zero React or DOM access.
 */

import type { GameEvent, Player } from '@/domain'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function eventInvolvesPlayer(
  event:
    | Pick<GameEvent, 'actorPlayerIds' | 'targetPlayerIds' | 'text'>
    | null
    | undefined,
  playerId: string,
  allPlayers: readonly Pick<Player, 'id' | 'name'>[],
): boolean {
  if (!event || !playerId) return false
  if (
    Array.isArray(event.actorPlayerIds) &&
    event.actorPlayerIds.includes(playerId)
  ) {
    return true
  }
  if (
    Array.isArray(event.targetPlayerIds) &&
    event.targetPlayerIds.includes(playerId)
  ) {
    return true
  }

  const text = event.text ?? ''
  if (!text) return false

  const idMentionRe = new RegExp(
    `@#${escapeRegExp(playerId)}(?![A-Za-z0-9_-])`,
  )
  if (idMentionRe.test(text)) return true

  const player = allPlayers.find((p) => p.id === playerId)
  const trimmedName = player?.name.trim() ?? ''
  if (trimmedName) {
    const nameMentionRe = new RegExp(
      `#${escapeRegExp(trimmedName)}(?![A-Za-z0-9_])`,
    )
    if (nameMentionRe.test(text)) return true
  }

  return false
}

export function computeEventMatchSet(
  events: readonly GameEvent[],
  playerId: string | null | undefined,
  allPlayers: readonly Pick<Player, 'id' | 'name'>[],
): Set<string> {
  const matched = new Set<string>()
  if (!playerId) return matched
  for (const ev of events) {
    if (eventInvolvesPlayer(ev, playerId, allPlayers)) {
      matched.add(ev.id)
    }
  }
  return matched
}
