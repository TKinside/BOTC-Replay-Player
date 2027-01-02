import type {
  AwardGrantEventPayload,
  AwardIconId,
  AwardToneId,
  CustomAwardDef,
  GameEvent,
  ManualPlayerStatusOverrides,
  Match,
  MatchPlayerAwardEntry,
  Phase,
  PhaseKind,
  Player,
  ScriptSnapshot,
} from './types'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { touchMatch } from './reduce'
import { OUTCOME_SOURCE_META_KEY, syncMatchOutcome } from './matchOutcome'

export const PLAYER_STATUS_OVERRIDES_META_KEY = 'playerStatusOverrides'
export const CUSTOM_SCRIPT_AUTHOR_META_KEY = 'customScriptAuthor'
export const DEMON_BLUFFS_META_KEY = 'demonBluffRoleIds'
export const FABLED_ROLES_META_KEY = 'fabledRoleIds'
export const FABLED_AUTO_IMPORT_PAYLOAD_KEY = 'fabledAutoImport'
export const PLAYER_AWARDS_META_KEY = 'playerAwards'
export const AWARD_GRANT_EVENT_PAYLOAD_KEY = 'awardGrant'
const MAX_MATCH_SCRIPT_AUTHOR_LENGTH = 36
const MAX_MATCH_SCRIPT_VERSION_LENGTH = 24
const MAX_DEMON_BLUFF_COUNT = 3
const MAX_AWARD_SNAPSHOT_NAME_LENGTH = 16
const MAX_AWARD_SNAPSHOT_DESC_LENGTH = 80
const MAX_AWARD_NOTE_LENGTH = 80
const VALID_AWARD_TONES = new Set<AwardToneId>([
  'brass',
  'crimson',
  'crystal',
  'sage',
  'plum',
])
const VALID_AWARD_ICONS = new Set<AwardIconId>([
  'medal',
  'crown',
  'eye',
  'mask',
  'shield',
  'flame',
  'skull',
  'star',
  'pig',
  'clown',
])

function normalizeSnapshotTone(raw: unknown): AwardToneId {
  return typeof raw === 'string' && VALID_AWARD_TONES.has(raw as AwardToneId)
    ? (raw as AwardToneId)
    : 'brass'
}

function normalizeSnapshotIcon(raw: unknown): AwardIconId | undefined {
  return typeof raw === 'string' && VALID_AWARD_ICONS.has(raw as AwardIconId)
    ? (raw as AwardIconId)
    : undefined
}

function normalizeBoundedSingleLine(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined
  const clean = raw.replace(/\r?\n/g, ' ').trim().slice(0, maxLen)
  return clean || undefined
}

function sanitizeAwardEntry(raw: unknown): MatchPlayerAwardEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const awardId = typeof rec.awardId === 'string' ? rec.awardId.trim() : ''
  const playerId = typeof rec.playerId === 'string' ? rec.playerId.trim() : ''
  const snapshotName = normalizeBoundedSingleLine(
    rec.snapshotName,
    MAX_AWARD_SNAPSHOT_NAME_LENGTH,
  )
  if (!awardId || !playerId || !snapshotName) return null
  const snapshotIcon = normalizeSnapshotIcon(rec.snapshotIcon)
  const snapshotDescription = normalizeBoundedSingleLine(
    rec.snapshotDescription,
    MAX_AWARD_SNAPSHOT_DESC_LENGTH,
  )
  const note = normalizeBoundedSingleLine(rec.note, MAX_AWARD_NOTE_LENGTH)
  return {
    awardId,
    playerId,
    snapshotName,
    snapshotTone: normalizeSnapshotTone(rec.snapshotTone),
    ...(snapshotIcon ? { snapshotIcon } : {}),
    ...(snapshotDescription ? { snapshotDescription } : {}),
    ...(note ? { note } : {}),
  }
}

function awardEntriesEqual(
  a: MatchPlayerAwardEntry,
  b: MatchPlayerAwardEntry,
): boolean {
  return (
    a.awardId === b.awardId &&
    a.playerId === b.playerId &&
    a.snapshotName === b.snapshotName &&
    a.snapshotTone === b.snapshotTone &&
    a.snapshotIcon === b.snapshotIcon &&
    a.snapshotDescription === b.snapshotDescription &&
    a.note === b.note
  )
}

/** Read a validated `payload.awardGrant` descriptor from a timeline event. */
export function readEventAwardGrant(
  event: Pick<GameEvent, 'payload'>,
): AwardGrantEventPayload | null {
  const raw = event.payload?.[AWARD_GRANT_EVENT_PAYLOAD_KEY]
  return sanitizeAwardEntry(raw)
}

/** Read deduplicated per-match player award grants from `match.meta`. */
export function readMatchPlayerAwards(
  match: Pick<Match, 'meta'>,
): MatchPlayerAwardEntry[] {
  const raw = match.meta?.[PLAYER_AWARDS_META_KEY]
  if (!Array.isArray(raw)) return []
  const out: MatchPlayerAwardEntry[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    const clean = sanitizeAwardEntry(item)
    if (!clean) continue
    const key = `${clean.awardId}::${clean.playerId}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

function writeAwardEntriesToMeta(
  meta: Record<string, unknown> | undefined,
  cleaned: readonly MatchPlayerAwardEntry[],
): Record<string, unknown> | undefined {
  const nextMeta = { ...(meta ?? {}) }
  if (cleaned.length === 0) {
    delete nextMeta[PLAYER_AWARDS_META_KEY]
  } else {
    nextMeta[PLAYER_AWARDS_META_KEY] = cleaned
  }
  return Object.keys(nextMeta).length > 0 ? nextMeta : undefined
}

/** Persist deduplicated player award entries in `match.meta`, pruning linked timeline events for removed awards. */
export function setMatchPlayerAwards(
  match: Match,
  entries: readonly MatchPlayerAwardEntry[],
): Match {
  const validPlayerIds = new Set(match.players.map((p) => p.id))
  const cleaned: MatchPlayerAwardEntry[] = []
  const seen = new Set<string>()
  for (const item of entries) {
    const clean = sanitizeAwardEntry(item)
    if (!clean || !validPlayerIds.has(clean.playerId)) continue
    const key = `${clean.awardId}::${clean.playerId}`
    if (seen.has(key)) continue
    seen.add(key)
    cleaned.push(clean)
  }
  const existing = readMatchPlayerAwards(match)
  const removedKeys = new Set<string>()
  for (const prev of existing) {
    const key = `${prev.awardId}::${prev.playerId}`
    if (!seen.has(key)) removedKeys.add(key)
  }
  const nextEvents =
    removedKeys.size > 0
      ? match.events.filter((ev) => {
          const grant = readEventAwardGrant(ev)
          if (!grant) return true
          return !removedKeys.has(`${grant.awardId}::${grant.playerId}`)
        })
      : match.events
  const eventsChanged = nextEvents.length !== match.events.length
  const hasKey = match.meta !== undefined && PLAYER_AWARDS_META_KEY in match.meta
  const awardsUnchanged =
    cleaned.length === existing.length &&
    cleaned.every((item, idx) => awardEntriesEqual(item, existing[idx]!)) &&
    (cleaned.length > 0 || !hasKey)
  if (awardsUnchanged && !eventsChanged) {
    return match
  }
  const nextMeta = writeAwardEntriesToMeta(match.meta, cleaned)
  const base: Match = {
    ...match,
    events: nextEvents,
    meta: nextMeta,
  }
  return touchMatch(eventsChanged ? syncMatchOutcome(base) : base)
}

/** Insert or update one `(awardId, playerId)` grant in `match.meta` without pruning events. */
export function upsertMatchPlayerAward(
  match: Match,
  entry: MatchPlayerAwardEntry,
): Match {
  const clean = sanitizeAwardEntry(entry)
  if (!clean || !match.players.some((p) => p.id === clean.playerId)) return match
  const existing = readMatchPlayerAwards(match)
  const idx = existing.findIndex(
    (item) => item.awardId === clean.awardId && item.playerId === clean.playerId,
  )
  if (idx >= 0) {
    const prev = existing[idx]!
    const merged: MatchPlayerAwardEntry = {
      ...clean,
      ...(clean.note !== undefined ? {} : prev.note ? { note: prev.note } : {}),
    }
    if (awardEntriesEqual(prev, merged)) return match
    const next = existing.slice()
    next[idx] = merged
    return { ...match, meta: writeAwardEntriesToMeta(match.meta, next) }
  }
  return {
    ...match,
    meta: writeAwardEntriesToMeta(match.meta, [...existing, clean]),
  }
}

/** Update the optional per-grant note on `(awardId, playerId)` and sync linked timeline events. */
export function updateMatchPlayerAwardNote(
  match: Match,
  input: { awardId: string; playerId: string; note?: string },
): Match {
  const existing = readMatchPlayerAwards(match)
  const idx = existing.findIndex(
    (item) => item.awardId === input.awardId && item.playerId === input.playerId,
  )
  if (idx < 0) return match
  const cleanNote = normalizeBoundedSingleLine(input.note, MAX_AWARD_NOTE_LENGTH)
  const prev = existing[idx]!
  const nextEntry: MatchPlayerAwardEntry = {
    awardId: prev.awardId,
    playerId: prev.playerId,
    snapshotName: prev.snapshotName,
    snapshotTone: prev.snapshotTone,
    ...(prev.snapshotIcon ? { snapshotIcon: prev.snapshotIcon } : {}),
    ...(prev.snapshotDescription ? { snapshotDescription: prev.snapshotDescription } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
  }
  let eventsChanged = false
  const nextEvents = match.events.map((ev) => {
    const grant = readEventAwardGrant(ev)
    if (!grant || grant.awardId !== input.awardId || grant.playerId !== input.playerId) {
      return ev
    }
    if (grant.note === cleanNote) return ev
    eventsChanged = true
    const nextGrant: AwardGrantEventPayload = {
      awardId: grant.awardId,
      playerId: grant.playerId,
      snapshotName: grant.snapshotName,
      snapshotTone: grant.snapshotTone,
      ...(grant.snapshotIcon ? { snapshotIcon: grant.snapshotIcon } : {}),
      ...(grant.snapshotDescription
        ? { snapshotDescription: grant.snapshotDescription }
        : {}),
      ...(cleanNote ? { note: cleanNote } : {}),
    }
    return {
      ...ev,
      payload: { ...ev.payload, [AWARD_GRANT_EVENT_PAYLOAD_KEY]: nextGrant },
    }
  })
  if (awardEntriesEqual(prev, nextEntry) && !eventsChanged) return match
  const nextAwards = existing.slice()
  nextAwards[idx] = nextEntry
  return touchMatch({
    ...match,
    events: nextEvents,
    meta: writeAwardEntriesToMeta(match.meta, nextAwards),
  })
}

/** Toggle a single `(award, player)` grant on the match, refreshing snapshots and pruning linked events on revoke. */
export function toggleMatchPlayerAward(
  match: Match,
  input: {
    award: Pick<CustomAwardDef, 'id' | 'name' | 'tone' | 'icon' | 'description'>
    playerId: string
    note?: string
  },
): Match {
  const existing = readMatchPlayerAwards(match)
  const hasMatch = existing.some(
    (item) => item.awardId === input.award.id && item.playerId === input.playerId,
  )
  if (hasMatch) {
    return setMatchPlayerAwards(
      match,
      existing.filter(
        (item) => !(item.awardId === input.award.id && item.playerId === input.playerId),
      ),
    )
  }
  const snapshotIcon = normalizeSnapshotIcon(input.award.icon)
  const snapshotDescription = normalizeBoundedSingleLine(
    input.award.description,
    MAX_AWARD_SNAPSHOT_DESC_LENGTH,
  )
  const note = normalizeBoundedSingleLine(input.note, MAX_AWARD_NOTE_LENGTH)
  return setMatchPlayerAwards(match, [
    ...existing,
    {
      awardId: input.award.id,
      playerId: input.playerId,
      snapshotName: input.award.name,
      snapshotTone: input.award.tone,
      ...(snapshotIcon ? { snapshotIcon } : {}),
      ...(snapshotDescription ? { snapshotDescription } : {}),
      ...(note ? { note } : {}),
    },
  ])
}

/** Read up to 3 deduplicated demon bluff role IDs from `match.meta`. */
export function readMatchDemonBluffs(match: Pick<Match, 'meta'>): string[] {
  const raw = match.meta?.[DEMON_BLUFFS_META_KEY]
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= MAX_DEMON_BLUFF_COUNT) break
  }
  return out
}

/** Persist up to 3 deduplicated demon bluff role IDs in `match.meta`. */
export function setMatchDemonBluffs(
  match: Match,
  roleIds: readonly string[],
): Match {
  const cleaned: string[] = []
  const seen = new Set<string>()
  for (const item of roleIds) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    cleaned.push(clean)
    if (cleaned.length >= MAX_DEMON_BLUFF_COUNT) break
  }
  const existing = readMatchDemonBluffs(match)
  const hasKey =
    match.meta !== undefined && DEMON_BLUFFS_META_KEY in match.meta
  if (
    cleaned.length === existing.length &&
    cleaned.every((id, idx) => id === existing[idx]) &&
    (cleaned.length > 0 || !hasKey)
  ) {
    return match
  }
  const nextMeta = { ...(match.meta ?? {}) }
  if (cleaned.length === 0) {
    delete nextMeta[DEMON_BLUFFS_META_KEY]
  } else {
    nextMeta[DEMON_BLUFFS_META_KEY] = cleaned
  }
  return touchMatch({
    ...match,
    meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
  })
}

/** Read deduplicated Fabled / Loric role IDs from `match.meta`. */
export function readMatchFabledRoles(match: Pick<Match, 'meta'>): string[] {
  const raw = match.meta?.[FABLED_ROLES_META_KEY]
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
  }
  return out
}

/** Persist deduplicated Fabled / Loric role IDs in `match.meta`. */
export function setMatchFabledRoles(
  match: Match,
  roleIds: readonly string[],
): Match {
  const cleaned: string[] = []
  const seen = new Set<string>()
  for (const item of roleIds) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    cleaned.push(clean)
  }
  const existing = readMatchFabledRoles(match)
  const hasKey =
    match.meta !== undefined && FABLED_ROLES_META_KEY in match.meta
  if (
    cleaned.length === existing.length &&
    cleaned.every((id, idx) => id === existing[idx]) &&
    (cleaned.length > 0 || !hasKey)
  ) {
    return match
  }
  const nextMeta = { ...(match.meta ?? {}) }
  if (cleaned.length === 0) {
    delete nextMeta[FABLED_ROLES_META_KEY]
  } else {
    nextMeta[FABLED_ROLES_META_KEY] = cleaned
  }
  return touchMatch({
    ...match,
    meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
  })
}

/** Read per-match custom script author override stored in `match.meta`. */
export function readMatchCustomScriptAuthor(
  match: Pick<Match, 'meta'>,
): string {
  const raw = match.meta?.[CUSTOM_SCRIPT_AUTHOR_META_KEY]
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/\r?\n/g, ' ')
    .trim()
    .slice(0, MAX_MATCH_SCRIPT_AUTHOR_LENGTH)
}

/**
 * Set or clear per-match custom script author override in `match.meta`
 * without mutating the underlying `match.script.author`.
 */
export function setMatchCustomScriptAuthor(
  match: Match,
  rawAuthor: string | undefined,
): Match {
  const clean =
    typeof rawAuthor === 'string'
      ? rawAuthor
          .replace(/\r?\n/g, ' ')
          .trim()
          .slice(0, MAX_MATCH_SCRIPT_AUTHOR_LENGTH)
      : ''
  const existing = readMatchCustomScriptAuthor(match)
  const hasKey =
    match.meta !== undefined && CUSTOM_SCRIPT_AUTHOR_META_KEY in match.meta
  if (clean === existing && (clean.length > 0 || !hasKey)) {
    return match
  }
  const nextMeta = { ...(match.meta ?? {}) }
  if (!clean) {
    delete nextMeta[CUSTOM_SCRIPT_AUTHOR_META_KEY]
  } else {
    nextMeta[CUSTOM_SCRIPT_AUTHOR_META_KEY] = clean
  }
  return touchMatch({
    ...match,
    meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
  })
}

function randomUuidFallback(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`
  }
  return `${prefix}-${randomUuidFallback()}`
}

export function createPlayer(
  name: string,
  seatIndex: number,
  roleId?: string,
): Player {
  return {
    id: newId('player'),
    seatIndex,
    name,
    roleId,
  }
}

export function addPlayer(
  match: Match,
  name: string,
  locale?: AppLocale,
): Match {
  const seatIndex = match.players.length
  const lng = locale ?? getCurrentLocale()
  const fallback = lng === 'en' ? `Player ${seatIndex + 1}` : `玩家${seatIndex + 1}`
  const player = createPlayer(name.trim() || fallback, seatIndex)
  return touchMatch({
    ...match,
    players: [...match.players, player],
  })
}

/**
 * Parse pasted / typed nickname text into seat-ready names.
 * Separators: newlines, Chinese 、, English commas, and whitespace runs.
 * Empty tokens after trim are dropped.
 */
export function parsePlayerNames(raw: string): string[] {
  return raw
    .split(/[\n\r、,\s]+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

/** Append many players in seat order; skips blank names. Single save via caller. */
export function addPlayers(match: Match, names: readonly string[]): Match {
  const cleaned = names.map((n) => n.trim()).filter((n) => n.length > 0)
  if (cleaned.length === 0) return match

  let seatIndex = match.players.length
  const added = cleaned.map((name) => {
    const player = createPlayer(name, seatIndex)
    seatIndex += 1
    return player
  })

  return touchMatch({
    ...match,
    players: [...match.players, ...added],
  })
}

export function updatePlayer(
  match: Match,
  playerId: string,
  patch: Partial<
    Pick<
      Player,
      'name' | 'alias' | 'roleId' | 'cognitiveOverrideRoleId' | 'tags'
    >
  >,
): Match {
  return touchMatch({
    ...match,
    players: match.players.map((p) =>
      p.id === playerId ? { ...p, ...patch } : p,
    ),
  })
}

export function removePlayer(match: Match, playerId: string): Match {
  const remaining = match.players
    .filter((p) => p.id !== playerId)
    .map((p, index) => ({ ...p, seatIndex: index }))
  const baseMeta = match.meta ? { ...match.meta } : undefined
  if (baseMeta && PLAYER_AWARDS_META_KEY in baseMeta) {
    const filteredAwards = readMatchPlayerAwards(match).filter(
      (entry) => entry.playerId !== playerId,
    )
    if (filteredAwards.length > 0) baseMeta[PLAYER_AWARDS_META_KEY] = filteredAwards
    else delete baseMeta[PLAYER_AWARDS_META_KEY]
  }
  return touchMatch({
    ...match,
    players: remaining,
    meta: baseMeta && Object.keys(baseMeta).length > 0 ? baseMeta : undefined,
  })
}

/** Swap seat positions (`seatIndex`) between two existing players while preserving stable player IDs. */
export function swapPlayerSeats(
  match: Match,
  playerIdA: string,
  playerIdB: string,
): Match {
  if (!playerIdA || !playerIdB || playerIdA === playerIdB) return match
  const playerA = match.players.find((p) => p.id === playerIdA)
  const playerB = match.players.find((p) => p.id === playerIdB)
  if (!playerA || !playerB) return match
  const seatA = playerA.seatIndex
  const seatB = playerB.seatIndex
  const nextPlayers = match.players
    .map((p) => {
      if (p.id === playerIdA) return { ...p, seatIndex: seatB }
      if (p.id === playerIdB) return { ...p, seatIndex: seatA }
      return p
    })
    .sort((a, b) => a.seatIndex - b.seatIndex)
  return touchMatch({ ...match, players: nextPlayers })
}

/** Move a player from `fromIndex` to `toIndex`, preserving all `player.id` UUIDs and re-indexing `seatIndex = 0..n-1`. */
export function movePlayerSeat(
  match: Match,
  fromIndex: number,
  toIndex: number,
): Match {
  const ordered = match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ordered.length ||
    toIndex >= ordered.length ||
    fromIndex === toIndex
  ) {
    return match
  }
  const [moved] = ordered.splice(fromIndex, 1)
  if (!moved) return match
  ordered.splice(toIndex, 0, moved)
  const nextPlayers = ordered.map((p, idx) => ({ ...p, seatIndex: idx }))
  return touchMatch({ ...match, players: nextPlayers })
}

/** Randomly shuffle all seated players' `seatIndex` values while preserving stable IDs and assignments. */
export function shufflePlayerSeats(
  match: Match,
  rng: () => number = Math.random,
): Match {
  if (match.players.length < 2) return match
  const ordered = match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  for (let i = ordered.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.max(0, Math.min(0.999999999, rng())) * (i + 1))
    const tmp = ordered[i]!
    ordered[i] = ordered[j]!
    ordered[j] = tmp
  }
  const nextPlayers = ordered.map((p, idx) => ({ ...p, seatIndex: idx }))
  return touchMatch({ ...match, players: nextPlayers })
}

export interface ReplaceOpeningSetupPlayerInput {
  name: string
  roleId?: string
  cognitiveOverrideRoleId?: string
}

export type ReconcileOpeningSetupPlayerInput = ReplaceOpeningSetupPlayerInput & {
  existingPlayerId?: string
}

export interface ReconcileMatchOpeningSetupInput {
  script?: ScriptSnapshot
  players: readonly ReconcileOpeningSetupPlayerInput[]
  demonBluffRoleIds?: readonly string[]
  fabledRoleIds?: readonly string[]
  preserveExtraTailPlayers?: boolean
  preserveEmptySeatNamesForIds?: ReadonlySet<string>
}

const GENERIC_EMPTY_SEAT_NAME_RE = /^(?:玩家\s*\d+|Player\s*\d+|空位|空座)$/i

/**
 * Losslessly reconcile opening setup (script, seat roster/assignments, and demon bluffs)
 * while preserving existing `player.id` UUIDs (matched by `existingPlayerId` then `seatIndex`),
 * so timeline mentions (`@#<playerId>`) remain intact.
 */
export function reconcileMatchOpeningSetup(
  match: Match,
  input: ReconcileMatchOpeningSetupInput,
): Match {
  const nextScript = input.script ?? match.script
  const scriptChanged = Boolean(
    input.script &&
      (input.script.id !== match.script.id ||
        input.script.name !== match.script.name),
  )
  const rawBaseMeta = scriptChanged
    ? stripCustomScriptAuthorMeta(match.meta)
    : match.meta
  const baseMeta = rawBaseMeta ? { ...rawBaseMeta } : undefined
  const normalizedBaseMeta =
    baseMeta && Object.keys(baseMeta).length > 0 ? baseMeta : undefined

  const existingOrdered = match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  const existingById = new Map(existingOrdered.map((p) => [p.id, p]))
  const usedIds = new Set<string>()

  const nextPlayers: Player[] = []

  input.players.forEach((entry, idx) => {
    let matched: Player | undefined
    if (
      entry.existingPlayerId &&
      existingById.has(entry.existingPlayerId) &&
      !usedIds.has(entry.existingPlayerId)
    ) {
      matched = existingById.get(entry.existingPlayerId)
    } else {
      const bySeat = existingOrdered[idx]
      if (bySeat && !usedIds.has(bySeat.id)) {
        matched = bySeat
      }
    }

    const incomingName = entry.name.trim()
    if (matched) {
      usedIds.add(matched.id)
      const keepPrevName = Boolean(
        input.preserveEmptySeatNamesForIds?.has(matched.id) &&
          (!incomingName || GENERIC_EMPTY_SEAT_NAME_RE.test(incomingName)),
      )
      const resolvedName = keepPrevName
        ? matched.name
        : incomingName || matched.name || `玩家${idx + 1}`
      const updated: Player = {
        ...matched,
        seatIndex: nextPlayers.length,
        name: resolvedName,
      }
      if (entry.roleId !== undefined) {
        updated.roleId = entry.roleId
      } else {
        delete updated.roleId
      }
      if (entry.cognitiveOverrideRoleId !== undefined) {
        updated.cognitiveOverrideRoleId = entry.cognitiveOverrideRoleId
      } else {
        delete updated.cognitiveOverrideRoleId
      }
      nextPlayers.push(updated)
      return
    }

    const created = createPlayer(
      incomingName || `玩家${nextPlayers.length + 1}`,
      nextPlayers.length,
      entry.roleId,
    )
    nextPlayers.push(
      entry.cognitiveOverrideRoleId
        ? { ...created, cognitiveOverrideRoleId: entry.cognitiveOverrideRoleId }
        : created,
    )
  })

  if (input.preserveExtraTailPlayers) {
    for (const prev of existingOrdered) {
      if (usedIds.has(prev.id)) continue
      nextPlayers.push({ ...prev, seatIndex: nextPlayers.length })
    }
  }

  let withSetup: Match = {
    ...match,
    script: nextScript,
    players: nextPlayers,
    meta: normalizedBaseMeta,
  }
  if (input.demonBluffRoleIds !== undefined) {
    withSetup = setMatchDemonBluffs(withSetup, input.demonBluffRoleIds)
  }
  if (input.fabledRoleIds !== undefined) {
    withSetup = setMatchFabledRoles(withSetup, input.fabledRoleIds)
  }
  return touchMatch(withSetup)
}

/**
 * Replace opening script, seat roster/assignments, and demon bluffs (used by
 * Grimoire state JSON import) without touching or fabricating event history.
 */
export function replaceMatchOpeningSetup(
  match: Match,
  input: {
    script?: ScriptSnapshot
    players: readonly ReplaceOpeningSetupPlayerInput[]
    demonBluffRoleIds?: readonly string[]
    fabledRoleIds?: readonly string[]
  },
): Match {
  const nextScript = input.script ?? match.script
  const rawBaseMeta = input.script
    ? stripCustomScriptAuthorMeta(match.meta)
    : match.meta
  const baseMeta = rawBaseMeta ? { ...rawBaseMeta } : undefined
  if (baseMeta && PLAYER_AWARDS_META_KEY in baseMeta) {
    delete baseMeta[PLAYER_AWARDS_META_KEY]
  }
  const normalizedBaseMeta =
    baseMeta && Object.keys(baseMeta).length > 0 ? baseMeta : undefined
  const nextPlayers: Player[] = input.players.map((entry, idx) => {
    const player = createPlayer(entry.name.trim() || `玩家${idx + 1}`, idx, entry.roleId)
    return entry.cognitiveOverrideRoleId
      ? { ...player, cognitiveOverrideRoleId: entry.cognitiveOverrideRoleId }
      : player
  })

  let withSetup: Match = {
    ...match,
    script: nextScript,
    players: nextPlayers,
    meta: normalizedBaseMeta,
  }
  if (input.demonBluffRoleIds !== undefined) {
    withSetup = setMatchDemonBluffs(withSetup, input.demonBluffRoleIds)
  }
  if (input.fabledRoleIds !== undefined) {
    withSetup = setMatchFabledRoles(withSetup, input.fabledRoleIds)
  }
  return touchMatch(withSetup)
}

export function assignRole(
  match: Match,
  playerId: string,
  roleId: string | undefined,
): Match {
  return updatePlayer(match, playerId, { roleId })
}

export function assignCognitiveOverrideRole(
  match: Match,
  playerId: string,
  cognitiveOverrideRoleId: string | undefined,
): Match {
  return updatePlayer(match, playerId, { cognitiveOverrideRoleId })
}

export function formatPhaseLabel(
  kind: PhaseKind,
  index: number,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (lng === 'en') return formatPhaseEnLabel(kind, index)
  if (kind === 'setup') return '准备阶段'
  if (kind === 'end') return '终局'
  if (kind === 'night') return `第 ${index} 夜`
  return `第 ${index} 天`
}

export function formatPhaseEnLabel(kind: PhaseKind, index: number): string {
  if (kind === 'setup') return 'Setup'
  if (kind === 'end') return 'End'
  if (kind === 'night') return `Night ${index}`
  return `Day ${index}`
}

/** Advance to next night/day phase (skips setup after first advance). */
export function advancePhase(match: Match): Match {
  const last = match.phases[match.phases.length - 1]
  let kind: PhaseKind
  let index: number

  if (!last || last.kind === 'setup') {
    kind = 'night'
    index = 1
  } else if (last.kind === 'night') {
    kind = 'day'
    index = last.index
  } else if (last.kind === 'day') {
    kind = 'night'
    index = last.index + 1
  } else {
    return match
  }

  const phase: Phase = {
    id: newId('phase'),
    kind,
    index,
    label: formatPhaseLabel(kind, index),
  }

  return touchMatch({
    ...match,
    phases: [...match.phases, phase],
  })
}

/**
 * Remove a phase and its events. Only the latest phase may be removed,
 * and at least one phase (usually setup) must remain.
 */
export function removePhase(match: Match, phaseId: string): Match {
  if (match.phases.length <= 1) return match
  const last = match.phases[match.phases.length - 1]
  if (!last || last.id !== phaseId) return match
  return touchMatch(
    syncMatchOutcome({
      ...match,
      phases: match.phases.slice(0, -1),
      events: match.events.filter((e) => e.phaseId !== phaseId),
    }),
  )
}

export interface ScriptSwitchConflictSeat {
  playerId: string
  seatIndex: number
  playerName: string
  lostRoleNames: string[]
}

export interface ScriptSwitchAnalysis {
  incompatibleSeats: ScriptSwitchConflictSeat[]
  /** Number of players retaining at least one compatible assigned role. */
  keptAssignedCount: number
  hasConflicts: boolean
}

/**
 * Inspect whether switching to `nextScript` would drop any already-assigned roles.
 */
export function analyzeScriptSwitch(
  match: Match,
  nextScript: ScriptSnapshot,
  locale?: AppLocale,
): ScriptSwitchAnalysis {
  const lng = locale ?? getCurrentLocale()
  const nextIds = new Set(nextScript.roles.map((r) => r.id))
  const currentNameById = new Map(
    match.script.roles.map((r) => [r.id, r.name]),
  )
  const incompatibleSeats: ScriptSwitchConflictSeat[] = []
  let keptAssignedCount = 0

  const ordered = match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)

  for (const player of ordered) {
    const lostRoleNames: string[] = []
    let keptAny = false

    if (player.roleId) {
      if (nextIds.has(player.roleId)) {
        keptAny = true
      } else {
        lostRoleNames.push(currentNameById.get(player.roleId) ?? player.roleId)
      }
    }
    if (player.cognitiveOverrideRoleId) {
      if (nextIds.has(player.cognitiveOverrideRoleId)) {
        keptAny = true
      } else {
        const label =
          currentNameById.get(player.cognitiveOverrideRoleId) ??
          player.cognitiveOverrideRoleId
        lostRoleNames.push(
          lng === 'en' ? `${label} (true role)` : `${label}（真实角色）`,
        )
      }
    }

    if (keptAny) keptAssignedCount += 1
    if (lostRoleNames.length > 0) {
      incompatibleSeats.push({
        playerId: player.id,
        seatIndex: player.seatIndex,
        playerName: player.name,
        lostRoleNames,
      })
    }
  }

  return {
    incompatibleSeats,
    keptAssignedCount,
    hasConflicts: incompatibleSeats.length > 0,
  }
}

function stripCustomScriptAuthorMeta(
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!meta || !(CUSTOM_SCRIPT_AUTHOR_META_KEY in meta)) return meta
  const nextMeta = { ...meta }
  delete nextMeta[CUSTOM_SCRIPT_AUTHOR_META_KEY]
  return Object.keys(nextMeta).length > 0 ? nextMeta : undefined
}

export function setMatchScriptVersion(
  match: Match,
  rawVersion: string | undefined,
): Match {
  const clean =
    typeof rawVersion === 'string'
      ? rawVersion
          .replace(/[\r\n]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, MAX_MATCH_SCRIPT_VERSION_LENGTH)
      : ''
  const existing = match.script.version?.trim() ?? ''
  if (clean === existing && (clean.length > 0 || !('version' in match.script))) {
    return match
  }
  const nextScript: ScriptSnapshot = { ...match.script }
  if (!clean) {
    delete nextScript.version
  } else {
    nextScript.version = clean
  }
  return touchMatch({ ...match, script: nextScript })
}

export function setScript(
  match: Match,
  script: ScriptSnapshot,
  options?: {
    clearIncompatibleRoles?: boolean
    syncScriptFabled?: boolean
  },
): Match {
  const nextMeta = stripCustomScriptAuthorMeta(match.meta)
  const scriptFabledIds = script.roles
    .filter((r) => r.faction === 'fabled' || r.faction === 'loric')
    .map((r) => r.id)
  if (!options?.clearIncompatibleRoles) {
    const base = touchMatch({ ...match, script, meta: nextMeta })
    return options?.syncScriptFabled
      ? setMatchFabledRoles(base, scriptFabledIds)
      : base
  }
  const nextIds = new Set(script.roles.map((r) => r.id))
  const nextPlayers = match.players.map((p) => {
    const roleId = p.roleId && nextIds.has(p.roleId) ? p.roleId : undefined
    const cognitiveOverrideRoleId =
      p.cognitiveOverrideRoleId && nextIds.has(p.cognitiveOverrideRoleId)
        ? p.cognitiveOverrideRoleId
        : undefined
    if (
      roleId === p.roleId &&
      cognitiveOverrideRoleId === p.cognitiveOverrideRoleId
    ) {
      return p
    }
    return { ...p, roleId, cognitiveOverrideRoleId }
  })
  const filteredBluffs = readMatchDemonBluffs({ meta: nextMeta }).filter((id) =>
    nextIds.has(id),
  )
  const base = touchMatch({
    ...match,
    script,
    meta: nextMeta,
    players: nextPlayers,
  })
  const withBluffs = setMatchDemonBluffs(base, filteredBluffs)
  if (options.syncScriptFabled) {
    return setMatchFabledRoles(withBluffs, scriptFabledIds)
  }
  const existingFabled = readMatchFabledRoles({ meta: nextMeta })
  if (existingFabled.length === 0) return withBluffs
  const filteredFabled = existingFabled.filter((id) => nextIds.has(id))
  return setMatchFabledRoles(withBluffs, filteredFabled)
}

/** Persist pruned manual status overrides into `match.meta.playerStatusOverrides` without altering SchemaVersion. */
export function updatePlayerStatusOverrides(
  match: Match,
  overrides: ManualPlayerStatusOverrides,
): Match {
  const cleaned: ManualPlayerStatusOverrides = {}
  for (const [playerId, entries] of Object.entries(overrides)) {
    const keys = Object.keys(entries)
    if (keys.length > 0) {
      cleaned[playerId] = { ...entries }
    }
  }
  const nextMeta = { ...(match.meta ?? {}) }
  if (Object.keys(cleaned).length === 0) {
    delete nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY]
  } else {
    nextMeta[PLAYER_STATUS_OVERRIDES_META_KEY] = cleaned
  }
  return touchMatch({
    ...match,
    meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
  })
}

/**
 * Manually override or clear `match.outcome` while recording `meta.outcomeSource`.
 * Passing `undefined` clears manual overrides and re-syncs from event logs.
 */
export function setMatchOutcome(
  match: Match,
  outcome: Match['outcome'] | undefined,
  source: 'manual' | 'log' = 'manual',
): Match {
  const nextMeta = { ...(match.meta ?? {}) }
  if (outcome === undefined) {
    delete nextMeta[OUTCOME_SOURCE_META_KEY]
    const cleared: Match = {
      ...match,
      meta: Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
    }
    delete cleared.outcome
    return touchMatch(syncMatchOutcome(cleared))
  }

  nextMeta[OUTCOME_SOURCE_META_KEY] = source
  const nextOutcome: NonNullable<Match['outcome']> = {
    winner: outcome.winner,
    ...(outcome.note ? { note: outcome.note } : {}),
  }
  return touchMatch({
    ...match,
    outcome: nextOutcome,
    meta: nextMeta,
  })
}
