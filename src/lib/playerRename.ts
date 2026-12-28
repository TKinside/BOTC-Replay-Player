import type { Match, Player } from '@/domain'
import { isSampleMatch } from './sampleMatch'

/** Normalize a player nickname to a case-insensitive trimmed lookup key. */
export function normalizeRenameNameKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Sanitize and flatten rename rules (`sourceNickname -> targetCanonicalName`).
 * Strips empty entries, self-mappings, and cycles while flattening transitive chains.
 */
export function normalizeRenameRules(
  raw: Readonly<Record<string, string>>,
): Record<string, string> {
  const stepMap = new Map<string, string>()

  for (const [rawKey, rawTarget] of Object.entries(raw)) {
    const key = normalizeRenameNameKey(rawKey)
    const target = rawTarget.trim()
    if (!key || !target) continue
    if (normalizeRenameNameKey(target) === key) continue
    stepMap.set(key, target)
  }

  const cleaned: Record<string, string> = {}
  for (const key of stepMap.keys()) {
    const visited = new Set<string>([key])
    let currentTarget = stepMap.get(key)!
    let cycled = false

    while (true) {
      const nextKey = normalizeRenameNameKey(currentTarget)
      const hop = stepMap.get(nextKey)
      if (!hop) break
      if (visited.has(nextKey)) {
        cycled = true
        break
      }
      visited.add(nextKey)
      currentTarget = hop
    }

    if (!cycled && normalizeRenameNameKey(currentTarget) !== key) {
      cleaned[key] = currentTarget
    }
  }

  return cleaned
}

export interface BulkPlayerRenameConflict {
  matchId: string
  matchLabel: string
  targetName: string
  conflictingNames: string[]
}

export interface BulkPlayerRenamePlan {
  rules: Record<string, string>
  updatedMatches: Match[]
  affectedMatchCount: number
  renamedSeatCount: number
  rewrittenEventCount: number
  rewrittenMentionCount: number
  skippedConflicts: BulkPlayerRenameConflict[]
  sampleMatchesSkipped: number
}

const PLAYER_MENTION_PREFIX = '@#'

/**
 * Safely rewrite explicit `#playerName` and `&playerName` mentions in a log line
 * while strictly preserving `@#playerId`, `[#hexColor|...]` color tags, longer-prefix
 * player names, and bare prose text.
 */
export function rewriteMatchPlayerMentions(
  text: string,
  originalPlayers: readonly Player[],
  renamedNameByPlayerId: ReadonlyMap<string, string>,
): { text: string; count: number } {
  if (!text || renamedNameByPlayerId.size === 0 || originalPlayers.length === 0) {
    return { text, count: 0 }
  }

  const playersByIdLen = originalPlayers
    .filter((p) => p.id.length > 0)
    .slice()
    .sort((a, b) => b.id.length - a.id.length)

  const playersByNameLen = originalPlayers
    .filter((p) => p.name.length > 0)
    .slice()
    .sort((a, b) => b.name.length - a.name.length)

  if (playersByNameLen.length === 0) {
    return { text, count: 0 }
  }

  let out = ''
  let count = 0
  let i = 0

  while (i < text.length) {
    // Preserve color-tag opener `[#` so `#hexColor` is never treated as a player mention.
    if (text[i] === '[' && text[i + 1] === '#') {
      out += '[#'
      i += 2
      continue
    }

    // Preserve `@#playerId` tokens verbatim.
    if (text.startsWith(PLAYER_MENTION_PREFIX, i)) {
      const rest = text.slice(i + PLAYER_MENTION_PREFIX.length)
      const hitId = playersByIdLen.find((p) => rest.startsWith(p.id))
      if (hitId) {
        out += PLAYER_MENTION_PREFIX + hitId.id
        i += PLAYER_MENTION_PREFIX.length + hitId.id.length
        continue
      }
      out += PLAYER_MENTION_PREFIX
      i += PLAYER_MENTION_PREFIX.length
      continue
    }

    // Match explicit `#playerName` and legacy `&playerName` mentions by longest name first.
    if (text[i] === '#' || text[i] === '&') {
      const sigil = text[i]!
      const rest = text.slice(i + 1)
      const hitPlayer = playersByNameLen.find((p) => rest.startsWith(p.name))
      if (hitPlayer) {
        const nextName = renamedNameByPlayerId.get(hitPlayer.id)
        if (nextName !== undefined) {
          out += sigil + nextName
          count += 1
        } else {
          out += sigil + hitPlayer.name
        }
        i += 1 + hitPlayer.name.length
        continue
      }
    }

    out += text[i]!
    i += 1
  }

  return count > 0 ? { text: out, count } : { text, count: 0 }
}

/**
 * Compute an immutable bulk player-rename plan across local matches.
 * Skips sample matches and any match where renaming would cause two distinct
 * seats to collide on the same final normalized name.
 */
export function planBulkPlayerRename(
  matches: readonly Match[],
  rawRules: Readonly<Record<string, string>>,
): BulkPlayerRenamePlan {
  const rules = normalizeRenameRules(rawRules)
  const emptyPlan: BulkPlayerRenamePlan = {
    rules,
    updatedMatches: [],
    affectedMatchCount: 0,
    renamedSeatCount: 0,
    rewrittenEventCount: 0,
    rewrittenMentionCount: 0,
    skippedConflicts: [],
    sampleMatchesSkipped: 0,
  }
  if (Object.keys(rules).length === 0) {
    return emptyPlan
  }

  const updatedMatches: Match[] = []
  const skippedConflicts: BulkPlayerRenameConflict[] = []
  let renamedSeatCount = 0
  let rewrittenEventCount = 0
  let rewrittenMentionCount = 0
  let sampleMatchesSkipped = 0

  for (const match of matches) {
    if (isSampleMatch(match)) {
      sampleMatchesSkipped += 1
      continue
    }

    const renamedNameByPlayerId = new Map<string, string>()
    const finalNameBuckets = new Map<
      string,
      Array<{ playerId: string; originalName: string; finalName: string; changed: boolean }>
    >()

    for (const player of match.players) {
      const nameKey = normalizeRenameNameKey(player.name)
      const mapped = nameKey ? rules[nameKey] : undefined
      const changed = mapped !== undefined && mapped !== player.name
      const finalName = changed ? mapped : player.name
      if (changed) {
        renamedNameByPlayerId.set(player.id, mapped)
      }
      const finalKey = normalizeRenameNameKey(finalName)
      if (!finalKey) continue
      const bucket = finalNameBuckets.get(finalKey)
      const entry = {
        playerId: player.id,
        originalName: player.name,
        finalName,
        changed,
      }
      if (bucket) {
        bucket.push(entry)
      } else {
        finalNameBuckets.set(finalKey, [entry])
      }
    }

    if (renamedNameByPlayerId.size === 0) {
      continue
    }

    // Only flag collisions involving at least one renamed seat so pre-existing
    // duplicate names on untouched seats never block unrelated renames.
    let matchConflict: BulkPlayerRenameConflict | null = null
    for (const bucket of finalNameBuckets.values()) {
      if (bucket.length < 2) continue
      if (!bucket.some((entry) => entry.changed)) continue
      const targetName =
        bucket.find((entry) => entry.changed)?.finalName ?? bucket[0]!.finalName
      const conflictingNames = Array.from(
        new Set(bucket.map((entry) => entry.originalName)),
      )
      matchConflict = {
        matchId: match.id,
        matchLabel: match.title?.trim() || match.script.name,
        targetName,
        conflictingNames,
      }
      break
    }

    if (matchConflict) {
      skippedConflicts.push(matchConflict)
      continue
    }

    const nextPlayers = match.players.map((player) => {
      const nextName = renamedNameByPlayerId.get(player.id)
      return nextName !== undefined ? { ...player, name: nextName } : player
    })

    let matchEventChanged = false
    let matchRewrittenEvents = 0
    let matchRewrittenMentions = 0

    const nextEvents = match.events.map((event) => {
      if (!event.text) return event
      const rewritten = rewriteMatchPlayerMentions(
        event.text,
        match.players,
        renamedNameByPlayerId,
      )
      if (rewritten.count === 0) return event
      matchEventChanged = true
      matchRewrittenEvents += 1
      matchRewrittenMentions += rewritten.count
      return { ...event, text: rewritten.text }
    })

    updatedMatches.push({
      ...match,
      players: nextPlayers,
      events: matchEventChanged ? nextEvents : match.events,
    })
    renamedSeatCount += renamedNameByPlayerId.size
    rewrittenEventCount += matchRewrittenEvents
    rewrittenMentionCount += matchRewrittenMentions
  }

  return {
    rules,
    updatedMatches,
    affectedMatchCount: updatedMatches.length,
    renamedSeatCount,
    rewrittenEventCount,
    rewrittenMentionCount,
    skippedConflicts,
    sampleMatchesSkipped,
  }
}
