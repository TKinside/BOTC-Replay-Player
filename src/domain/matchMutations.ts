import type {
  ManualPlayerStatusOverrides,
  Match,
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
const MAX_MATCH_SCRIPT_AUTHOR_LENGTH = 36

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

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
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
  return touchMatch({ ...match, players: remaining })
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

export function setScript(
  match: Match,
  script: ScriptSnapshot,
  options?: { clearIncompatibleRoles?: boolean },
): Match {
  const nextMeta = stripCustomScriptAuthorMeta(match.meta)
  if (!options?.clearIncompatibleRoles) {
    return touchMatch({ ...match, script, meta: nextMeta })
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
  return touchMatch({ ...match, script, meta: nextMeta, players: nextPlayers })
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
