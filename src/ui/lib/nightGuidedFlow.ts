import type {
  Match,
  Phase,
  RoleDef,
  ScriptCustomRoleActionsMap,
} from '@/domain'
import { cleanRoleId } from '@/adapters/script/normalize'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import {
  ABILITY_USE_PREDICATE_RE,
  NEGATED_ABILITY_USE_RE,
} from '@/lib/abilitySuggestions'
import {
  CUSTOM_QUICK_ACTION_PAYLOAD_KEY,
  isRoleAllCustomOncePerGame,
} from '@/lib/customRoleQuickActions'
import { lookupCuratedRoleSpec } from '@/lib/curatedRoleSuggestions'
import { parseLogText, stripTextColorMarkup } from '@/lib/customTextCompose'
import {
  CLAIM_PREFIX_TAG,
  CLAIM_PREFIX_TAG_EN,
  resolveSubjectClauses,
} from '@/lib/logSubjectParse'
import {
  computeTableNightOrderRanks,
  getOrderedNightActors,
  makeNightAbilityKey,
  makeNightSlotKey,
  resolveRoleNightOrderForScript,
  type NightAbilitySource,
  type NightOrderKind,
  type SeatNightOrderSlot,
  type TableNightOrderResult,
} from '@/lib/nightOrder'
import {
  isRealGrimoireDead,
  readOnceAbilityOverride,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import {
  derivePlayerTimeline,
  extractPlayerStateChanges,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'

export interface NightGuidedActorItem {
  slotKey: string
  abilityKey: string
  player: EffectivePlayer
  roleId: string
  role: RoleDef
  source: NightAbilitySource
  rank: number
  logged: boolean
  skipped: boolean
  dead: boolean
  worksWhileDead?: boolean
  exhausted: boolean
  autoExhausted: boolean
  hasManualExhaustedOverride: boolean
  isOncePerGame: boolean
  isOneTimeGainedFirstNight?: boolean
  isNext: boolean
}

export type NightGuidedSlotState = NightGuidedActorItem

export interface NightGuidedProgress {
  nightKind: NightOrderKind
  /** Active (non-exhausted) night-order slots in waking order. */
  actors: NightGuidedActorItem[]
  /** All slots (including exhausted reference badges) keyed by playerId. */
  allSlotsByPlayerId: Map<string, NightGuidedSlotState[]>
  loggedCount: number
  totalAliveCount: number
  exhaustedThisPhaseAliveCount: number
  nextActor: NightGuidedActorItem | null
  allAliveDone: boolean
}

export interface TableNightViewState {
  tableNightOrder: TableNightOrderResult
  hasAnyFirstNight: boolean
  hasAnyOtherNight: boolean
  firstSlotsByPlayerId: Map<string, NightGuidedSlotState[]>
  otherSlotsByPlayerId: Map<string, NightGuidedSlotState[]>
  /** Active (non-exhausted) first-night slots in waking order. */
  firstActors: NightGuidedActorItem[]
  /** Active (non-exhausted) other-night slots in waking order. */
  otherActors: NightGuidedActorItem[]
  progress: NightGuidedProgress | null
}

const PASSIVE_OR_VICTIM_RE =
  /^(?:死亡|死了|复活|中毒|醉酒|疯狂|陷入疯狂|解除|恢复|不再|被处决|被[^，,。]{0,8}杀死|现在是|声称自己是|died\b|was\s+executed\b|became\s+(?:poisoned|drunk|mad)\b|is\s+now\b|claimed\b)/i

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

interface GainedRoleTimingMeta {
  gainedEventIdx: number
  gainedPhaseIdx: number
  gainedPhaseId: string
  targetOneTimePhaseId?: string
}

function isSummaryOrClaimedText(plain: string): boolean {
  const trimmed = plain.trim()
  if (!trimmed) return false
  if (
    trimmed.includes(CLAIM_PREFIX_TAG) ||
    trimmed.includes(CLAIM_PREFIX_TAG_EN)
  ) {
    return true
  }
  return trimmed.startsWith('昨晚') || trimmed.startsWith('Last night')
}

function resolveLeadingPlayerAuthorIds(
  plain: string,
  roles: readonly RoleDef[],
  players: readonly EffectivePlayer[],
): string[] {
  const segments = parseLogText(plain, { roles, players })
  for (const seg of segments) {
    if (seg.kind === 'text' && !seg.value.trim()) continue
    if (seg.kind === 'player') {
      return [seg.player.id]
    }
    break
  }
  return []
}

function resolveAuthorPredicateStats(
  plain: string,
  actorIds: readonly string[],
  roles: readonly RoleDef[],
  players: readonly EffectivePlayer[],
  isNightPhase: boolean,
): Map<string, { hasActiveUse: boolean; hasNegated: boolean }> {
  const result = new Map<string, { hasActiveUse: boolean; hasNegated: boolean }>()
  if (!plain.trim()) return result

  const segments = parseLogText(plain, { roles, players })
  const clauses = resolveSubjectClauses(segments, roles, players)

  for (const clause of clauses) {
    if (clause.isClaimedAction) continue
    const pred = clause.predicateText.replace(/^\s+/, '')
    const isNegated = NEGATED_ABILITY_USE_RE.test(pred)
    const isActiveClause = !isNegated && ABILITY_USE_PREDICATE_RE.test(pred)
    for (const pid of clause.playerIds) {
      const entry = result.get(pid) ?? { hasActiveUse: false, hasNegated: false }
      if (isNegated) entry.hasNegated = true
      else if (isActiveClause) entry.hasActiveUse = true
      result.set(pid, entry)
    }
  }

  if (isNightPhase) {
    const trimmed = plain.trim()
    for (const pid of actorIds) {
      if (result.has(pid)) continue
      const isNegated = NEGATED_ABILITY_USE_RE.test(trimmed)
      if (isNegated) {
        result.set(pid, { hasActiveUse: false, hasNegated: true })
        continue
      }
      // Custom night free-text by actor (not victim-only state message)
      const tailMatch = clauses.find((c) => c.playerIds.includes(pid))
      const tail = (tailMatch?.predicateText ?? trimmed).replace(/^\s+/, '')
      if (tail && !PASSIVE_OR_VICTIM_RE.test(tail)) {
        result.set(pid, { hasActiveUse: true, hasNegated: false })
      }
    }
  }

  return result
}

function buildPhaseScopedPlayers(
  inputPlayers: readonly EffectivePlayer[],
  futureOnlyGainedKeys: ReadonlySet<string>,
): EffectivePlayer[] {
  if (futureOnlyGainedKeys.size === 0) return inputPlayers.slice()
  return inputPlayers.map((player) => {
    if (!player.gainedAbilities || player.gainedAbilities.length === 0) {
      return player
    }
    const filtered = player.gainedAbilities.filter(
      (item) =>
        item.kind !== 'role' ||
        !futureOnlyGainedKeys.has(`${player.id}::${item.roleId}`),
    )
    if (filtered.length === player.gainedAbilities.length) return player
    return {
      ...player,
      gainedAbilities: filtered,
    }
  })
}

function doesNightSlotWorkWhileDead(role: RoleDef, roleId: string): boolean {
  if (role.raw?.worksWhileDead === true) return true
  const cleanId = cleanRoleId(roleId)
  // Spy's night Grimoire view is alive-only (only passive misregistration works while dead).
  if (cleanId === 'spy') return false
  const curated = lookupCuratedRoleSpec(cleanId)
  if (!curated?.mechanics.worksWhileDead) return false
  return curated.mechanics.timing.some(
    (t) => t === 'other-nights' || t === 'every-night',
  )
}

function buildSlotsMapForKind(
  players: readonly EffectivePlayer[],
  tableOrder: TableNightOrderResult,
  kind: NightOrderKind,
  deadPlayerIds: ReadonlySet<string>,
  autoExhaustedSlotKeys: ReadonlySet<string>,
  match: Match,
  loggedSlotKeys: ReadonlySet<string>,
  skippedSlotKeys: ReadonlySet<string>,
  skippedPlayerIds: ReadonlySet<string>,
  nextActorSlotKey: string | null,
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap,
): {
  slotsByPlayerId: Map<string, NightGuidedSlotState[]>
  activeActors: NightGuidedActorItem[]
} {
  const slotsByPlayerId = new Map<string, NightGuidedSlotState[]>()
  for (const player of players) {
    const rankInfo = tableOrder.byPlayerId.get(player.id)
    const rawSlots: readonly SeatNightOrderSlot[] =
      (kind === 'first'
        ? rankInfo?.firstNightSlots
        : rankInfo?.otherNightSlots) ?? []
    if (rawSlots.length === 0) continue

    const dead = deadPlayerIds.has(player.id)
    const built: NightGuidedSlotState[] = rawSlots.map((slot) => {
      const isOncePerGame =
        slot.isOncePerGame ||
        isRoleAllCustomOncePerGame(slot.roleId, customQuickActionsByRoleId)
      const autoExhausted = autoExhaustedSlotKeys.has(slot.slotKey)
      const manual = readOnceAbilityOverride(
        match,
        player.id,
        slot.abilityKey,
      )
      const exhausted = manual !== undefined ? manual : autoExhausted
      const hasManualExhaustedOverride =
        manual !== undefined && manual !== autoExhausted
      const logged = !exhausted && loggedSlotKeys.has(slot.slotKey)
      const skipped =
        skippedSlotKeys.has(slot.slotKey) || skippedPlayerIds.has(player.id)
      const worksWhileDead = doesNightSlotWorkWhileDead(slot.role, slot.roleId)
      return {
        slotKey: slot.slotKey,
        abilityKey: slot.abilityKey,
        player,
        roleId: slot.roleId,
        role: slot.role,
        source: slot.source,
        rank: slot.rank,
        logged,
        skipped,
        dead,
        ...(worksWhileDead ? { worksWhileDead: true } : {}),
        exhausted,
        autoExhausted,
        hasManualExhaustedOverride,
        isOncePerGame,
        ...(slot.isOneTimeGainedFirstNight
          ? { isOneTimeGainedFirstNight: true }
          : {}),
        isNext: nextActorSlotKey === slot.slotKey,
      }
    })
    slotsByPlayerId.set(player.id, built)
  }

  const orderedRaw = getOrderedNightActors(players, tableOrder, kind)
  const slotLookup = new Map<string, NightGuidedSlotState>()
  for (const list of slotsByPlayerId.values()) {
    for (const s of list) slotLookup.set(s.slotKey, s)
  }

  const activeActors: NightGuidedActorItem[] = []
  for (const item of orderedRaw) {
    const state = slotLookup.get(item.slotKey)
    if (!state || state.exhausted) continue
    activeActors.push(state)
  }

  return { slotsByPlayerId, activeActors }
}

/**
 * Compute full multi-ability Night-Order state (First Night, Other Nights,
 * once-per-game exhaustion, and per-slot guided progress) as of `phase`.
 */
export function computeTableNightViewState(input: {
  match: Match
  phase: Phase | undefined
  players: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap
  skippedPlayerIds?: ReadonlySet<string>
  skippedSlotKeys?: ReadonlySet<string>
  extraLoggedPlayerIds?: ReadonlySet<string>
  extraLoggedSlotKeys?: ReadonlySet<string>
  timeline?: PlayerTimeline
}): TableNightViewState {
  const { match, customQuickActionsByRoleId } = input
  const timeline = input.timeline ?? derivePlayerTimeline(match)
  const targetPhaseIdx = input.phase
    ? match.phases.findIndex((p) => p.id === input.phase!.id)
    : match.phases.length - 1
  const effectiveStopIdx =
    targetPhaseIdx >= 0 ? targetPhaseIdx : match.phases.length - 1

  const phaseIndexById = new Map(match.phases.map((p, idx) => [p.id, idx]))
  const roleById = new Map(match.script.roles.map((r) => [r.id, r]))

  // Ordered events across ALL phases to detect future-only gained abilities when rewound.
  const orderedAllEvents: Array<{
    event: Match['events'][number]
    phaseIdx: number
    phase: Phase
  }> = []
  const seenEvIds = new Set<string>()
  for (let pIdx = 0; pIdx < match.phases.length; pIdx++) {
    const ph = match.phases[pIdx]!
    for (const ev of match.events) {
      if (ev.phaseId !== ph.id) continue
      seenEvIds.add(ev.id)
      orderedAllEvents.push({ event: ev, phaseIdx: pIdx, phase: ph })
    }
  }
  for (const ev of match.events) {
    if (seenEvIds.has(ev.id)) continue
    const lastIdx = Math.max(0, match.phases.length - 1)
    const ph = match.phases[lastIdx]
    if (ph) orderedAllEvents.push({ event: ev, phaseIdx: lastIdx, phase: ph })
  }

  const gainedMeta = new Map<string, GainedRoleTimingMeta>()
  const futureOnlyGainedKeys = new Set<string>()
  const mainRoleSinceEventIdx = new Map<string, number>()
  const lostOwnPhaseIdxByPlayer = new Map<string, number>()

  for (let evIdx = 0; evIdx < orderedAllEvents.length; evIdx++) {
    const { event, phaseIdx, phase: evPhase } = orderedAllEvents[evIdx]!
    if (!event.text) continue
    const beforePlayers =
      timeline.playersBeforeEvent.get(event.id) ?? input.players
    const changes = extractPlayerStateChanges(event.text, {
      roles: match.script.roles,
      players: beforePlayers,
      fallbackActorPlayerId: event.actorPlayerIds?.[0],
    })
    for (const ch of changes) {
      if (phaseIdx <= effectiveStopIdx) {
        if (ch.roleId !== undefined) {
          mainRoleSinceEventIdx.set(ch.playerId, evIdx)
          lostOwnPhaseIdxByPlayer.delete(ch.playerId)
        }
        if (ch.ownAbilityState === 'lost') {
          lostOwnPhaseIdxByPlayer.set(ch.playerId, phaseIdx)
        } else if (ch.ownAbilityState === 'restored') {
          lostOwnPhaseIdxByPlayer.delete(ch.playerId)
        }
        if (ch.lostAllGainedAbilities) {
          for (const existingKey of Array.from(gainedMeta.keys())) {
            if (existingKey.startsWith(`${ch.playerId}::`)) {
              gainedMeta.delete(existingKey)
              futureOnlyGainedKeys.delete(existingKey)
            }
          }
        } else if (ch.lostAbility?.kind === 'role') {
          const key = `${ch.playerId}::${ch.lostAbility.roleId}`
          gainedMeta.delete(key)
          futureOnlyGainedKeys.delete(key)
        }
        if (ch.gainedAbility?.kind === 'role') {
          const key = `${ch.playerId}::${ch.gainedAbility.roleId}`
          futureOnlyGainedKeys.delete(key)
          if (!gainedMeta.has(key)) {
            let targetOneTimePhaseId: string | undefined
            if (evPhase.kind === 'night' && evPhase.index >= 2) {
              targetOneTimePhaseId = evPhase.id
            } else if (evPhase.kind === 'day' || evPhase.kind === 'setup') {
              const nextOther = match.phases
                .slice(phaseIdx + 1)
                .find((p) => p.kind === 'night' && p.index >= 2)
              targetOneTimePhaseId = nextOther?.id
            }
            gainedMeta.set(key, {
              gainedEventIdx: evIdx,
              gainedPhaseIdx: phaseIdx,
              gainedPhaseId: evPhase.id,
              targetOneTimePhaseId,
            })
          }
        }
      } else if (ch.gainedAbility?.kind === 'role') {
        const key = `${ch.playerId}::${ch.gainedAbility.roleId}`
        if (!gainedMeta.has(key)) {
          futureOnlyGainedKeys.add(key)
        }
      }
    }
  }

  const scopedPlayers = buildPhaseScopedPlayers(
    input.players,
    futureOnlyGainedKeys,
  )

  const oneTimeOtherNightGainedByPlayerId = new Map<string, Set<string>>()
  for (const player of scopedPlayers) {
    for (const gained of player.gainedAbilities ?? []) {
      if (gained.kind !== 'role') continue
      const role =
        roleById.get(gained.roleId) ??
        officialRoleLibrary.getRoleSync(cleanRoleId(gained.roleId))
      if (!role) continue
      const order = resolveRoleNightOrderForScript(role, match.script.meta)
      if (order.firstNight === undefined || order.otherNight !== undefined) {
        continue
      }
      const meta = gainedMeta.get(`${player.id}::${gained.roleId}`)
      if (!meta?.targetOneTimePhaseId) continue
      const targetIdx = phaseIndexById.get(meta.targetOneTimePhaseId)
      if (targetIdx !== undefined && effectiveStopIdx >= targetIdx) {
        let set = oneTimeOtherNightGainedByPlayerId.get(player.id)
        if (!set) {
          set = new Set()
          oneTimeOtherNightGainedByPlayerId.set(player.id, set)
        }
        set.add(role.id)
      }
    }
  }

  const tableNightOrder = computeTableNightOrderRanks(
    scopedPlayers,
    match.script.roles,
    match.script.meta,
    { oneTimeOtherNightGainedByPlayerId },
  )

  // Attribute events chronologically up through effectiveStopIdx to compute:
  // 1) auto-exhausted once-per-game slots (both main and gained),
  // 2) per-slot logged state in the current target night phase.
  const autoExhaustedSlotKeys = new Set<string>()
  const exhaustedInCurrentPhaseSlotKeys = new Set<string>()
  const loggedInCurrentPhaseSlotKeys = new Set<string>()
  const consumedSlotsByPhase = new Map<string, Set<string>>()
  // Track committed custom quick-action IDs and phase indexes per player up to effectiveStopIdx
  const usedCustomActionPhaseByPlayer = new Map<string, Map<string, number>>()

  const getPlayerOrderedSlots = (
    playerId: string,
    kind: NightOrderKind | 'any',
  ): SeatNightOrderSlot[] => {
    const rankInfo = tableNightOrder.byPlayerId.get(playerId)
    if (!rankInfo) return []
    if (kind === 'first') return rankInfo.firstNightSlots
    if (kind === 'other') return rankInfo.otherNightSlots
    // Outside night phase (day/setup): merge main + unique gained slots
    const merged: SeatNightOrderSlot[] = []
    const seenAbility = new Set<string>()
    for (const slot of [
      ...rankInfo.firstNightSlots,
      ...rankInfo.otherNightSlots,
    ]) {
      if (seenAbility.has(slot.abilityKey)) continue
      seenAbility.add(slot.abilityKey)
      merged.push(slot)
    }
    return merged
  }

  for (let evIdx = 0; evIdx < orderedAllEvents.length; evIdx++) {
    const { event, phaseIdx, phase: evPhase } = orderedAllEvents[evIdx]!
    if (phaseIdx > effectiveStopIdx) break

    const plain = event.text ? stripTextColorMarkup(event.text) : ''
    if (plain && isSummaryOrClaimedText(plain)) continue

    const beforePlayers =
      timeline.playersBeforeEvent.get(event.id) ?? scopedPlayers
    const explicitActors =
      event.actorPlayerIds && event.actorPlayerIds.length > 0
        ? event.actorPlayerIds.filter(Boolean)
        : resolveAuthorFallback(plain, match.script.roles, beforePlayers)

    if (explicitActors.length === 0) continue

    const changes = event.text
      ? extractPlayerStateChanges(event.text, {
          roles: match.script.roles,
          players: beforePlayers,
          fallbackActorPlayerId: explicitActors[0],
        })
      : []
    const gainActorIds = new Set(
      changes
        .filter((c) => c.gainedAbility !== undefined)
        .map((c) => c.playerId),
    )
    const passiveAbilityChangeIds = new Set(
      changes
        .filter(
          (c) =>
            c.lostAbility !== undefined ||
            c.lostAllGainedAbilities ||
            c.ownAbilityState !== undefined,
        )
        .map((c) => c.playerId),
    )

    const predicateStats = resolveAuthorPredicateStats(
      plain,
      explicitActors,
      match.script.roles,
      beforePlayers,
      evPhase.kind === 'night',
    )

    const evKind = resolveNightKindForPhase(evPhase)
    const explicitSlotKey =
      typeof event.payload?.nightSlotKey === 'string'
        ? event.payload.nightSlotKey
        : undefined
    let phaseConsumed = consumedSlotsByPhase.get(evPhase.id)
    if (!phaseConsumed) {
      phaseConsumed = new Set()
      consumedSlotsByPhase.set(evPhase.id, phaseConsumed)
    }

    const rawCustomQaIds = event.payload?.[CUSTOM_QUICK_ACTION_PAYLOAD_KEY]
    const evCustomQaIds = Array.isArray(rawCustomQaIds)
      ? rawCustomQaIds.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0,
        )
      : []
    if (evCustomQaIds.length > 0) {
      for (const pid of explicitActors) {
        let byQa = usedCustomActionPhaseByPlayer.get(pid)
        if (!byQa) {
          byQa = new Map<string, number>()
          usedCustomActionPhaseByPlayer.set(pid, byQa)
        }
        for (const qid of evCustomQaIds) {
          byQa.set(qid.trim(), phaseIdx)
        }
      }
    }

    for (const pid of explicitActors) {
      const stats = predicateStats.get(pid)
      const isNegated = Boolean(stats?.hasNegated)
      const isActiveUse = Boolean(stats?.hasActiveUse) && !isNegated
      const isGainEvent = gainActorIds.has(pid)
      if (passiveAbilityChangeIds.has(pid) && !isGainEvent && !isActiveUse) {
        continue
      }
      if (isGainEvent) {
        const isCauseGain = /(?:（|\()\s*(?:因|due\s+to|from)\s+/i.test(plain)
        const mainSlot = getPlayerOrderedSlots(pid, 'any').find(
          (s) => s.source === 'main',
        )
        const hasChoiceVerb = /(?:选择了|\bchose\b)/i.test(plain)
        if (isCauseGain || (!mainSlot?.isOncePerGame && !hasChoiceVerb)) {
          continue
        }
      }

      const candidateSlots = getPlayerOrderedSlots(pid, evKind ?? 'any').filter(
        (slot) => {
          if (slot.source === 'main') {
            const since = mainRoleSinceEventIdx.get(pid)
            return since === undefined || evIdx > since
          }
          const meta = gainedMeta.get(`${pid}::${slot.roleId}`)
          return meta ? evIdx > meta.gainedEventIdx : true
        },
      )

      if (candidateSlots.length === 0) {
        if (isActiveUse && isGainEvent) {
          // Player gained an ability even if current phase kind wasn't matching main's night type:
          // exhaust main if main is a pure once-per-game night role.
          const anyMain = getPlayerOrderedSlots(pid, 'any').find(
            (s) => s.source === 'main',
          )
          if (anyMain && anyMain.isOncePerGame) {
            autoExhaustedSlotKeys.add(anyMain.slotKey)
            if (input.phase && evPhase.id === input.phase.id) {
              exhaustedInCurrentPhaseSlotKeys.add(anyMain.slotKey)
            }
          }
        }
        continue
      }

      let chosen: SeatNightOrderSlot | undefined
      if (
        explicitSlotKey &&
        explicitSlotKey.startsWith(`${pid}::`) &&
        candidateSlots.some((s) => s.slotKey === explicitSlotKey)
      ) {
        chosen = candidateSlots.find((s) => s.slotKey === explicitSlotKey)
      } else if (isGainEvent) {
        chosen = candidateSlots.find((s) => s.source === 'main')
      } else {
        chosen =
          candidateSlots.find(
            (s) =>
              !autoExhaustedSlotKeys.has(s.slotKey) &&
              !phaseConsumed.has(s.slotKey),
          ) ??
          candidateSlots.find((s) => !autoExhaustedSlotKeys.has(s.slotKey)) ??
          candidateSlots[0]
      }

      if (!chosen) continue

      phaseConsumed.add(chosen.slotKey)
      if (input.phase && evPhase.id === input.phase.id) {
        loggedInCurrentPhaseSlotKeys.add(chosen.slotKey)
      }
      if (isActiveUse && chosen.isOncePerGame) {
        autoExhaustedSlotKeys.add(chosen.slotKey)
        if (input.phase && evPhase.id === input.phase.id) {
          exhaustedInCurrentPhaseSlotKeys.add(chosen.slotKey)
        }
      }
    }
  }

  // Check per-script custom quick actions where ALL actions for a role are once-per-game.
  if (customQuickActionsByRoleId) {
    for (const player of scopedPlayers) {
      const usedMap = usedCustomActionPhaseByPlayer.get(player.id)
      if (!usedMap || usedMap.size === 0) continue
      for (const slot of getPlayerOrderedSlots(player.id, 'any')) {
        if (!isRoleAllCustomOncePerGame(slot.roleId, customQuickActionsByRoleId)) {
          continue
        }
        const actions =
          customQuickActionsByRoleId[slot.roleId] ??
          customQuickActionsByRoleId[slot.roleId.trim().toLowerCase()] ??
          []
        if (actions.length === 0) continue
        let maxPhaseIdx = -1
        let allUsed = true
        for (const act of actions) {
          const usedAtIdx = usedMap.get(act.id)
          if (usedAtIdx === undefined) {
            allUsed = false
            break
          }
          if (usedAtIdx > maxPhaseIdx) maxPhaseIdx = usedAtIdx
        }
        if (allUsed) {
          autoExhaustedSlotKeys.add(slot.slotKey)
          if (input.phase && maxPhaseIdx === effectiveStopIdx) {
            exhaustedInCurrentPhaseSlotKeys.add(slot.slotKey)
          }
        }
      }
    }
  }

  // Mute main night-order slot when player currently has lost their own native ability.
  for (const [playerId, lostPhaseIdx] of lostOwnPhaseIdxByPlayer) {
    const mainSlotKey = makeNightSlotKey(playerId, 'main')
    autoExhaustedSlotKeys.add(mainSlotKey)
    if (input.phase && lostPhaseIdx === effectiveStopIdx) {
      exhaustedInCurrentPhaseSlotKeys.add(mainSlotKey)
    }
  }

  // Handle one-time first-night-only gained abilities on Other Nights
  for (const [playerId, roleSet] of oneTimeOtherNightGainedByPlayerId) {
    for (const roleId of roleSet) {
      const meta = gainedMeta.get(`${playerId}::${roleId}`)
      const targetIdx = meta?.targetOneTimePhaseId
        ? phaseIndexById.get(meta.targetOneTimePhaseId)
        : undefined
      if (targetIdx === undefined) continue
      const slotKey = makeNightSlotKey(
        playerId,
        makeNightAbilityKey('gained', roleId),
      )
      if (effectiveStopIdx > targetIdx) {
        autoExhaustedSlotKeys.add(slotKey)
      } else if (
        effectiveStopIdx === targetIdx &&
        loggedInCurrentPhaseSlotKeys.has(slotKey)
      ) {
        autoExhaustedSlotKeys.add(slotKey)
        exhaustedInCurrentPhaseSlotKeys.add(slotKey)
      }
    }
  }

  // Merge extra optimistically-logged slots/players (used immediately on commit before match prop settles)
  if (input.extraLoggedSlotKeys) {
    for (const sk of input.extraLoggedSlotKeys) {
      loggedInCurrentPhaseSlotKeys.add(sk)
    }
  }
  const currentNightKind = resolveNightKindForPhase(input.phase)
  if (currentNightKind && input.extraLoggedPlayerIds) {
    for (const pid of input.extraLoggedPlayerIds) {
      const slots = getPlayerOrderedSlots(pid, currentNightKind).filter(
        (s) =>
          !autoExhaustedSlotKeys.has(s.slotKey) &&
          !loggedInCurrentPhaseSlotKeys.has(s.slotKey),
      )
      if (slots[0]) {
        loggedInCurrentPhaseSlotKeys.add(slots[0].slotKey)
        if (slots[0].isOncePerGame || slots[0].isOneTimeGainedFirstNight) {
          autoExhaustedSlotKeys.add(slots[0].slotKey)
          exhaustedInCurrentPhaseSlotKeys.add(slots[0].slotKey)
        }
      }
    }
  }

  const deadPlayerIds = new Set<string>()
  for (const player of scopedPlayers) {
    if (isRealGrimoireDead(input.liveStatusSync?.byPlayerId.get(player.id))) {
      deadPlayerIds.add(player.id)
    }
  }

  const skippedSlotKeys = input.skippedSlotKeys ?? new Set<string>()
  const skippedPlayerIds = input.skippedPlayerIds ?? new Set<string>()

  // Build First Night & Other Nights views
  const firstBuilt = buildSlotsMapForKind(
    scopedPlayers,
    tableNightOrder,
    'first',
    deadPlayerIds,
    autoExhaustedSlotKeys,
    match,
    currentNightKind === 'first' ? loggedInCurrentPhaseSlotKeys : new Set(),
    currentNightKind === 'first' ? skippedSlotKeys : new Set(),
    currentNightKind === 'first' ? skippedPlayerIds : new Set(),
    null,
    customQuickActionsByRoleId,
  )
  const otherBuilt = buildSlotsMapForKind(
    scopedPlayers,
    tableNightOrder,
    'other',
    deadPlayerIds,
    autoExhaustedSlotKeys,
    match,
    currentNightKind === 'other' ? loggedInCurrentPhaseSlotKeys : new Set(),
    currentNightKind === 'other' ? skippedSlotKeys : new Set(),
    currentNightKind === 'other' ? skippedPlayerIds : new Set(),
    null,
    customQuickActionsByRoleId,
  )

  let progress: NightGuidedProgress | null = null
  if (currentNightKind && input.phase) {
    const activeSet =
      currentNightKind === 'first' ? firstBuilt : otherBuilt
    let nextSlotKey: string | null = null
    let totalAliveCount = 0
    let loggedCount = 0

    for (const item of activeSet.activeActors) {
      if (item.dead && !item.worksWhileDead) continue
      totalAliveCount += 1
      if (item.logged) loggedCount += 1
      if (nextSlotKey === null && !item.logged && !item.skipped) {
        nextSlotKey = item.slotKey
      }
    }

    let exhaustedThisPhaseAliveCount = 0
    for (const list of activeSet.slotsByPlayerId.values()) {
      for (const slot of list) {
        if (
          slot.exhausted &&
          (!slot.dead || slot.worksWhileDead) &&
          exhaustedInCurrentPhaseSlotKeys.has(slot.slotKey)
        ) {
          exhaustedThisPhaseAliveCount += 1
        }
      }
    }

    for (const item of activeSet.activeActors) {
      item.isNext = item.slotKey === nextSlotKey
    }
    const nextActor =
      activeSet.activeActors.find((a) => a.isNext) ?? null

    progress = {
      nightKind: currentNightKind,
      actors: activeSet.activeActors,
      allSlotsByPlayerId: activeSet.slotsByPlayerId,
      loggedCount,
      totalAliveCount,
      exhaustedThisPhaseAliveCount,
      nextActor,
      allAliveDone:
        (activeSet.activeActors.length > 0 ||
          exhaustedThisPhaseAliveCount > 0) &&
        nextActor === null,
    }
  }

  return {
    tableNightOrder,
    hasAnyFirstNight: tableNightOrder.hasAnyFirstNight,
    hasAnyOtherNight: tableNightOrder.hasAnyOtherNight,
    firstSlotsByPlayerId: firstBuilt.slotsByPlayerId,
    otherSlotsByPlayerId: otherBuilt.slotsByPlayerId,
    firstActors: firstBuilt.activeActors,
    otherActors: otherBuilt.activeActors,
    progress,
  }
}

function resolveAuthorFallback(
  plain: string,
  roles: readonly RoleDef[],
  players: readonly EffectivePlayer[],
): string[] {
  return plain ? resolveLeadingPlayerAuthorIds(plain, roles, players) : []
}

/**
 * Compute per-slot Night-Order completion & next-actor pointer for `phase`.
 */
export function computeNightGuidedProgress(input: {
  match: Match
  phase: Phase | undefined
  players: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap
  skippedPlayerIds?: ReadonlySet<string>
  skippedSlotKeys?: ReadonlySet<string>
  extraLoggedPlayerIds?: ReadonlySet<string>
  extraLoggedSlotKeys?: ReadonlySet<string>
  timeline?: PlayerTimeline
}): NightGuidedProgress | null {
  return computeTableNightViewState(input).progress
}
