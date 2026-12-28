import type { Match, Phase, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { computeRoleTruthHint } from '@/lib/abilityTruthHelper'
import { readRoleAbilityText, resolveSeatRoles } from '@/lib/cognitiveOverride'
import { resolveCuratedRoleSpec } from '@/lib/curatedRoleSuggestions'
import { playerMentionToken } from '@/lib/customTextCompose'
import {
  computeTableNightOrderRanks,
  resolveRoleNightOrderForScript,
  type TableNightOrderResult,
} from '@/lib/nightOrder'
import {
  deriveLivePlayerStatuses,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import {
  inferMechanicsFromAbilityText,
  lookupWikiRole,
  type WikiRoleMechanics,
} from '@/lib/wikiRoleIndex'
import type {
  BridgeChatClassification,
  BridgeChatTurn,
  BridgeFilteredChatterItem,
  BridgePendingCard,
  GrimoireBridgeStChatMessageEvent,
  LiveBridgeEventInput,
} from './types'

const WRAITH_MIRROR_RE = /^\s*\[亡魂\]\[/u

/** Layer 3 veto regex for player questions / rule discussions. */
export const QUESTION_OR_RULE_VETO_RE =
  /吗|？|\?|问下|请问|能不能|算不算|如果|机制|规则|怎么玩|什么意思/u

const COMPLEX_FREEFORM_ROLE_IDS = new Set([
  'savant',
  'fisherman',
  'amnesiac',
  'wizard',
  'yaggababble',
])

const DAY_ST_VISIT_ABILITY_RE =
  /每个白天|拜访说书人|公开猜测|公开选择|在白天|\beach\s+day\b|\bvisit\s+the\s+storyteller\b|\bduring\s+the\s+day\b/i

const SIMPLE_YES_NO_RE =
  /^(?:是|否|有|无|没有|对|错|相同|不同|一致|不一致|善良|邪恶|好人|坏人|顺时针|逆时针|yes|no|true|false|same|different|good|evil|clockwise|counter-?clockwise)[。！!.]?$/i

const SIMPLE_NUMBER_RE =
  /^(?:结果[：:\s]*)?(?:为|是)?\s*([0-5])(?:\s*(?:名|个|位|对|步|人|票|只))?[。！!.]?$/i

const SIMPLE_SEAT_SELECTION_RE =
  /^(?:我?(?:选|选择|查|查验|看|点|指|保|守|毒|杀|刀|换|赌|猜|保护|投毒|杀死)?\s*)?(?:\d{1,2}\s*号?(?:\s*(?:[、,，和与&\s]|以及)\s*\d{1,2}\s*号?)*)[。！!.]?$/i

const SIMPLE_SENTENCE_SPLIT_RE = /[。；;\n]/

/** Layer 1 detector: Wraith mirror relays always start with `[亡魂][`. */
export function isWraithMirrorMessage(text: string): boolean {
  return WRAITH_MIRROR_RE.test(text)
}

export interface BridgeChatFilterContext {
  match: Match
  phase: Phase
  players?: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  /** Explicit player IDs whose main ability in this phase is already settled. */
  settledPlayerIds?: ReadonlySet<string>
  /** Also treat players who already have an ability/custom event in `phase.id` as settled. Defaults to true. */
  inferSettledFromMatchEvents?: boolean
  nightOrder?: TableNightOrderResult
  locale?: AppLocale
}

export interface AggregateChatTurnsOptions {
  /** Default false — never auto-commit chat Q&A unless caller explicitly opts in. */
  autoCommitSimpleQa?: boolean
  /** Optional existing pending cards in this phase to merge additional consecutive turns into. */
  existingCards?: readonly BridgePendingCard[]
}

export interface AggregateChatTurnsResult {
  pendingCards: BridgePendingCard[]
  filteredChatter: BridgeFilteredChatterItem[]
  discardedWraithCount: number
}

function canonicalRoleKey(role: Pick<RoleDef, 'id' | 'name'> | undefined): string {
  if (!role) return ''
  const wiki = lookupWikiRole(role, 'zh-CN')
  if (wiki?.id) return wiki.id.toLowerCase().replace(/[^a-z0-9]/g, '')
  return role.id.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchPlayerForChat(
  event: Pick<GrimoireBridgeStChatMessageEvent, 'playerId' | 'seatIndex' | 'playerName'>,
  players: readonly EffectivePlayer[],
): EffectivePlayer | undefined {
  const byId = players.find((p) => p.id === event.playerId)
  if (byId) return byId
  if (
    typeof event.seatIndex === 'number' &&
    Number.isInteger(event.seatIndex) &&
    event.seatIndex >= 0
  ) {
    const bySeat = players.find((p) => p.seatIndex === event.seatIndex)
    if (bySeat) return bySeat
  }
  const normalizedName = event.playerName.trim().toLowerCase()
  if (normalizedName) {
    const byName = players.find(
      (p) => p.name.trim().toLowerCase() === normalizedName,
    )
    if (byName) return byName
  }
  return undefined
}

function resolveRoleMechanicsForBridge(
  role: RoleDef,
): {
  mechanics: Pick<WikiRoleMechanics, 'timing' | 'oncePerGame' | 'worksWhileDead'>
  categories: string[]
  abilityText: string
} {
  const wiki = lookupWikiRole(role, 'zh-CN')
  const abilityText = readRoleAbilityText(role) || wiki?.ability || ''
  const curated = resolveCuratedRoleSpec(role, wiki?.id, abilityText)
  const mechanics =
    curated?.mechanics ??
    wiki?.mechanics ??
    inferMechanicsFromAbilityText(abilityText)
  return {
    mechanics,
    categories: wiki?.categories ?? [],
    abilityText,
  }
}

function isRoleActiveInPhase(params: {
  role: RoleDef
  phase: Phase
  isDead: boolean
  match: Match
  playerId: string
  nightOrder?: TableNightOrderResult
}): { active: boolean; reason?: 'dead_no_ability' | 'role_not_active_in_phase' } {
  const { role, phase, isDead, match, playerId, nightOrder } = params
  const { mechanics, categories, abilityText } = resolveRoleMechanicsForBridge(role)

  const worksWhileDead =
    mechanics.worksWhileDead || categories.includes('死后能力保留')
  const hasOnDeathTrigger =
    mechanics.timing.includes('on-death') ||
    mechanics.timing.includes('on-execution') ||
    categories.includes('死亡触发能力')

  if (phase.kind === 'end') {
    return { active: false, reason: 'role_not_active_in_phase' }
  }

  if (phase.kind === 'day') {
    if (isDead && !worksWhileDead && !hasOnDeathTrigger) {
      return { active: false, reason: 'dead_no_ability' }
    }
    const isDayRole =
      mechanics.timing.includes('day') ||
      categories.includes('拜访说书人') ||
      DAY_ST_VISIT_ABILITY_RE.test(abilityText)
    if (!isDayRole) {
      return { active: false, reason: 'role_not_active_in_phase' }
    }
    return { active: true }
  }

  if (phase.kind === 'setup') {
    if (
      mechanics.timing.includes('setup') ||
      mechanics.timing.includes('first-night')
    ) {
      return { active: true }
    }
    return { active: false, reason: 'role_not_active_in_phase' }
  }

  // Night phase
  if (isDead && !worksWhileDead && !hasOnDeathTrigger) {
    return { active: false, reason: 'dead_no_ability' }
  }

  const isFirstNight = phase.index <= 1
  const tableRank = nightOrder?.byPlayerId.get(playerId)
  const slotHit = isFirstNight
    ? Boolean(tableRank && tableRank.firstNightSlots.length > 0)
    : Boolean(tableRank && tableRank.otherNightSlots.length > 0)
  if (slotHit) {
    return { active: true }
  }

  const resolvedOrder = resolveRoleNightOrderForScript(role, match.script.meta)
  const orderHit = isFirstNight
    ? resolvedOrder.firstNight !== undefined
    : resolvedOrder.otherNight !== undefined
  if (orderHit) {
    return { active: true }
  }

  const timingHit = isFirstNight
    ? mechanics.timing.includes('first-night') ||
      mechanics.timing.includes('every-night')
    : mechanics.timing.includes('other-nights') ||
      mechanics.timing.includes('every-night')
  if (timingHit) {
    return { active: true }
  }

  if (isDead && hasOnDeathTrigger) {
    return { active: true }
  }

  return { active: false, reason: 'role_not_active_in_phase' }
}

function collectSettledPlayerIds(
  context: BridgeChatFilterContext,
): Set<string> {
  const settled = new Set<string>(context.settledPlayerIds ?? [])
  if (context.inferSettledFromMatchEvents === false) {
    return settled
  }
  const passiveTypes = new Set(['nomination', 'execution', 'death', 'revive'])
  for (const ev of context.match.events) {
    if (ev.phaseId !== context.phase.id) continue
    if (passiveTypes.has(ev.typeId)) continue
    for (const actorId of ev.actorPlayerIds ?? []) {
      settled.add(actorId)
    }
  }
  return settled
}

/**
 * 4-layer anti-chatter classifier for Storyteller <-> Player private messages:
 * - Layer 1: Wraith mirror strip (`[亡魂][`) -> discard immediately (`'wraith_mirror'`).
 * - Layer 2: Role timing whitelist using `curatedRoleSuggestions`, `wikiRoleIndex`, `nightOrder`,
 *   and perceived role via `resolveSeatRoles` (so Drunk/Lunatic/Marionette wake on perceived role).
 * - Layer 3: Question/rule veto regex.
 * - Layer 4: Once-per-phase settled lock.
 */
export function classifyBridgeChatMessage(
  event: GrimoireBridgeStChatMessageEvent,
  context: BridgeChatFilterContext,
): BridgeChatClassification {
  // Layer 1: Wraith mirror strip & empty guard
  if (isWraithMirrorMessage(event.text)) {
    return {
      disposition: 'discard',
      layer: 1,
      reason: 'wraith_mirror',
    }
  }
  if (!event.text.trim()) {
    return {
      disposition: 'discard',
      layer: 1,
      reason: 'empty',
    }
  }

  const players =
    context.players ?? derivePlayerTimeline(context.match).latestPlayers
  const liveStatusSync =
    context.liveStatusSync ?? deriveLivePlayerStatuses(context.match)
  const nightOrder =
    context.nightOrder ??
    computeTableNightOrderRanks(
      players,
      context.match.script.roles,
      context.match.script.meta,
    )

  const matchedPlayer = matchPlayerForChat(event, players)
  const resolvedRoles = matchedPlayer
    ? resolveSeatRoles(matchedPlayer, context.match.script.roles, context.locale)
    : undefined
  // Cognitive override: players wake & chat with ST according to their perceived role (`mainRole`).
  const activeCheckRole = resolvedRoles?.mainRole ?? resolvedRoles?.trueRole

  // Layer 2: Role timing whitelist (including gained abilities if any)
  if (matchedPlayer) {
    const isDead = Boolean(liveStatusSync.byPlayerId.get(matchedPlayer.id)?.dead)
    const candidateRoles: RoleDef[] = []
    if (activeCheckRole) candidateRoles.push(activeCheckRole)
    for (const gained of matchedPlayer.gainedAbilities ?? []) {
      if (gained.kind !== 'role') continue
      const gainedDef = context.match.script.roles.find(
        (r) => r.id === gained.roleId,
      )
      if (gainedDef && !candidateRoles.some((r) => r.id === gainedDef.id)) {
        candidateRoles.push(gainedDef)
      }
    }

    if (candidateRoles.length > 0) {
      let anyActive = false
      let firstFailureReason: 'dead_no_ability' | 'role_not_active_in_phase' =
        'role_not_active_in_phase'
      for (const role of candidateRoles) {
        const check = isRoleActiveInPhase({
          role,
          phase: context.phase,
          isDead,
          match: context.match,
          playerId: matchedPlayer.id,
          nightOrder,
        })
        if (check.active) {
          anyActive = true
          break
        }
        if (check.reason === 'dead_no_ability') {
          firstFailureReason = 'dead_no_ability'
        }
      }
      if (!anyActive) {
        return {
          disposition: 'filter',
          layer: 2,
          reason: firstFailureReason,
          matchedPlayerId: matchedPlayer.id,
          perceivedRoleId: resolvedRoles?.mainRole?.id,
          trueRoleId: resolvedRoles?.trueRole?.id,
        }
      }
    }
  }

  // Layer 3: Question / rule veto regex
  if (QUESTION_OR_RULE_VETO_RE.test(event.text)) {
    return {
      disposition: 'filter',
      layer: 3,
      reason: 'question_or_rule_veto',
      matchedPlayerId: matchedPlayer?.id,
      perceivedRoleId: resolvedRoles?.mainRole?.id,
      trueRoleId: resolvedRoles?.trueRole?.id,
    }
  }

  // Layer 4: Once-per-phase settled lock
  const settled = collectSettledPlayerIds(context)
  if (
    (matchedPlayer && settled.has(matchedPlayer.id)) ||
    settled.has(event.playerId)
  ) {
    return {
      disposition: 'filter',
      layer: 4,
      reason: 'already_settled',
      matchedPlayerId: matchedPlayer?.id,
      perceivedRoleId: resolvedRoles?.mainRole?.id,
      trueRoleId: resolvedRoles?.trueRole?.id,
    }
  }

  return {
    disposition: 'accept',
    matchedPlayerId: matchedPlayer?.id,
    perceivedRoleId: resolvedRoles?.mainRole?.id,
    trueRoleId: resolvedRoles?.trueRole?.id,
  }
}

function extractTargetPlayersFromText(
  text: string,
  players: readonly EffectivePlayer[],
): EffectivePlayer[] {
  const found: EffectivePlayer[] = []
  const seen = new Set<string>()
  const addPlayer = (p: EffectivePlayer | undefined) => {
    if (!p || seen.has(p.id)) return
    seen.add(p.id)
    found.push(p)
  }

  // 1. Match seat numbers (1-based)
  const seatRe = /(?<![0-9])(\d{1,2})\s*号?(?![0-9])/g
  for (const m of text.matchAll(seatRe)) {
    const num = Number(m[1])
    if (!Number.isInteger(num) || num < 1 || num > players.length) continue
    const seatPlayer = players.find((p) => p.seatIndex === num - 1)
    addPlayer(seatPlayer)
  }

  // 2. Match explicit player names (longest first to avoid partial overlap)
  const sortedByNameLen = [...players].sort(
    (a, b) => b.name.length - a.name.length,
  )
  const lower = text.toLowerCase()
  for (const p of sortedByNameLen) {
    const name = p.name.trim()
    if (name.length < 2) continue
    if (lower.includes(name.toLowerCase())) {
      addPlayer(p)
    }
  }

  return found
}

function matchScriptRoleInText(
  text: string,
  roles: readonly RoleDef[],
  locale: AppLocale,
): RoleDef | undefined {
  const trimmed = text.trim().replace(/[。！!.]$/, '').trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()
  for (const r of roles) {
    const zh = localizeRoleName(r, 'zh-CN').toLowerCase()
    const en = localizeRoleName(r, 'en').toLowerCase()
    const loc = localizeRoleName(r, locale).toLowerCase()
    const rawId = r.id.toLowerCase()
    if (lower === zh || lower === en || lower === loc || lower === rawId) {
      return r
    }
  }
  // Check substring match for short answers like "是投毒者" / "角色：投毒者"
  if (trimmed.length <= 20) {
    for (const r of roles) {
      const zh = localizeRoleName(r, 'zh-CN')
      const en = localizeRoleName(r, 'en')
      if ((zh.length >= 2 && trimmed.includes(zh)) || (en.length >= 3 && lower.includes(en.toLowerCase()))) {
        return r
      }
    }
  }
  return undefined
}

function isSimpleAnswerText(
  text: string,
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  locale: AppLocale,
): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > 36) return false
  if (SIMPLE_SENTENCE_SPLIT_RE.test(trimmed.replace(/[。.]$/, ''))) return false
  if (SIMPLE_NUMBER_RE.test(trimmed)) return true
  if (SIMPLE_YES_NO_RE.test(trimmed)) return true
  if (SIMPLE_SEAT_SELECTION_RE.test(trimmed)) return true
  if (matchScriptRoleInText(trimmed, roles, locale)) return true
  const matchedPlayers = extractTargetPlayersFromText(trimmed, players)
  if (matchedPlayers.length > 0 && trimmed.length <= 24) return true
  return false
}

function isSimplePlayerTurnText(
  text: string,
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  locale: AppLocale,
): boolean {
  const trimmed = text.trim()
  if (!trimmed || trimmed.length > 36) return false
  if (SIMPLE_SENTENCE_SPLIT_RE.test(trimmed.replace(/[。.]$/, ''))) return false
  if (SIMPLE_SEAT_SELECTION_RE.test(trimmed)) return true
  if (SIMPLE_YES_NO_RE.test(trimmed)) return true
  if (matchScriptRoleInText(trimmed, roles, locale)) return true
  const matchedPlayers = extractTargetPlayersFromText(trimmed, players)
  if (matchedPlayers.length > 0 && trimmed.length <= 28) return true
  return false
}

function normalizeSimpleAnswerDisplay(
  raw: string,
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  locale: AppLocale,
): string {
  const trimmed = raw.trim().replace(/[。！!.]$/, '').trim()
  const isEn = locale === 'en'
  const numMatch = trimmed.match(SIMPLE_NUMBER_RE)
  if (numMatch?.[1] !== undefined) {
    return trimmed
  }
  if (/^(?:是|yes|true)$/i.test(trimmed)) return isEn ? 'Yes' : '是'
  if (/^(?:否|no|false)$/i.test(trimmed)) return isEn ? 'No' : '否'
  if (/^有$/i.test(trimmed)) return isEn ? 'Yes' : '有'
  if (/^(?:无|没有)$/i.test(trimmed)) return isEn ? 'No' : '无'

  const matchedRole = matchScriptRoleInText(trimmed, roles, locale)
  if (matchedRole && trimmed.length <= 16) {
    return localizeRoleName(matchedRole, locale)
  }

  const matchedPlayers = extractTargetPlayersFromText(trimmed, players)
  if (matchedPlayers.length > 0 && SIMPLE_SEAT_SELECTION_RE.test(trimmed)) {
    return matchedPlayers
      .map((p) => playerMentionToken(p.id))
      .join(isEn ? ', ' : '、')
  }
  return trimmed
}

function buildCardDraft(params: {
  phase: Phase
  match: Match
  players: readonly EffectivePlayer[]
  liveStatusSync: PlayerStatusSyncResult
  matchedPlayer?: EffectivePlayer
  playerId: string
  seatIndex?: number
  playerName: string
  turns: BridgeChatTurn[]
  autoCommitSimpleQa: boolean
  locale: AppLocale
}): BridgePendingCard {
  const {
    phase,
    match,
    players,
    liveStatusSync,
    matchedPlayer,
    playerId,
    seatIndex,
    playerName,
    turns,
    autoCommitSimpleQa,
    locale,
  } = params
  const isEn = locale === 'en'
  const resolvedRoles = matchedPlayer
    ? resolveSeatRoles(matchedPlayer, match.script.roles, locale)
    : undefined
  const perceivedRole = resolvedRoles?.mainRole ?? resolvedRoles?.trueRole
  const roleKey = canonicalRoleKey(perceivedRole)
  const roleName = perceivedRole
    ? localizeRoleName(perceivedRole, locale)
    : undefined

  const playerTurns = turns.filter((t) => t.direction === 'player_to_st')
  const stTurns = turns.filter((t) => t.direction === 'st_to_player')

  const playerCombined = playerTurns.map((t) => t.text.trim()).join(' / ')
  const stCombined = stTurns.map((t) => t.text.trim()).join(isEn ? '; ' : '；')

  const selectedTargets = playerTurns.flatMap((t) =>
    extractTargetPlayersFromText(t.text, players),
  )
  const uniqueTargets: EffectivePlayer[] = []
  const seenTargetIds = new Set<string>()
  for (const t of selectedTargets) {
    if (seenTargetIds.has(t.id)) continue
    seenTargetIds.add(t.id)
    uniqueTargets.push(t)
  }
  const targetPlayerIds = uniqueTargets.map((t) => t.id)

  const isComplexRole = COMPLEX_FREEFORM_ROLE_IDS.has(roleKey)
  const allPlayerTurnsSimple = playerTurns.every((t) =>
    isSimplePlayerTurnText(t.text, players, match.script.roles, locale),
  )
  const allStTurnsSimple = stTurns.every((t) =>
    isSimpleAnswerText(t.text, players, match.script.roles, locale),
  )
  const hasAnyTurn = turns.length > 0
  const isSimpleQa =
    hasAnyTurn &&
    !isComplexRole &&
    allPlayerTurnsSimple &&
    allStTurnsSimple &&
    turns.length <= 4

  const needsByokPolish = !isSimpleQa
  const autoCommitEligible = autoCommitSimpleQa && isSimpleQa

  const actorToken = matchedPlayer
    ? playerMentionToken(matchedPlayer.id)
    : playerName
  const targetTokens = uniqueTargets.map((p) => playerMentionToken(p.id))
  const normalizedStAnswer =
    stTurns.length === 1
      ? normalizeSimpleAnswerDisplay(
          stTurns[0]!.text,
          players,
          match.script.roles,
          locale,
        )
      : stCombined

  let suggestedText: string
  if (targetTokens.length > 0 && stTurns.length > 0) {
    suggestedText = isEn
      ? `${actorToken} chose ${targetTokens.join(', ')}, learned: ${normalizedStAnswer}.`
      : `${actorToken}选择了${targetTokens.join('、')}，得知了：${normalizedStAnswer}。`
  } else if (stTurns.length > 0) {
    suggestedText = isEn
      ? `${actorToken} learned: ${normalizedStAnswer}.`
      : `${actorToken}得知了：${normalizedStAnswer}。`
  } else if (targetTokens.length > 0) {
    suggestedText = isEn
      ? `${actorToken} chose ${targetTokens.join(', ')}.`
      : `${actorToken}选择了${targetTokens.join('、')}。`
  } else {
    const rawSummary = playerCombined || stCombined
    suggestedText = isEn
      ? `${actorToken} interacted with Storyteller: ${rawSummary}.`
      : `${actorToken}与说书人交互：${rawSummary}。`
  }

  const truthHint =
    matchedPlayer && perceivedRole
      ? computeRoleTruthHint(
          {
            match,
            phase,
            actorPlayer: matchedPlayer,
            actorRole: perceivedRole,
            allPlayers: players,
            liveStatusSync,
            ...(targetPlayerIds.length > 0
              ? { selectedTargetIds: targetPlayerIds }
              : {}),
            locale,
          },
          locale,
        )
      : null

  const sourceSeqs = turns.map((t) => t.seq)
  const createdAt = turns[0]?.occurredAt ?? new Date().toISOString()
  const updatedAt = turns[turns.length - 1]?.occurredAt ?? createdAt
  const stablePlayerKey = matchedPlayer?.id ?? playerId

  const eventInput: LiveBridgeEventInput = {
    typeId: 'ability',
    text: suggestedText,
    ...(matchedPlayer ? { actorPlayerIds: [matchedPlayer.id] } : {}),
    ...(targetPlayerIds.length > 0 ? { targetPlayerIds } : {}),
    payload: {
      liveBridge: {
        kind: 'st_chat_message',
        sourceSeqs,
        isSimpleQa,
        needsByokPolish,
      },
    },
    sourceSeqs,
    occurredAt: updatedAt,
  }

  return {
    id: `pending:${phase.id}:${stablePlayerKey}`,
    phaseId: phase.id,
    playerId,
    ...(matchedPlayer ? { matchedPlayerId: matchedPlayer.id } : {}),
    ...(matchedPlayer
      ? { seatIndex: matchedPlayer.seatIndex }
      : seatIndex !== undefined
        ? { seatIndex }
        : {}),
    playerName: matchedPlayer?.name ?? playerName,
    ...(perceivedRole ? { roleId: perceivedRole.id } : {}),
    ...(roleName ? { roleName } : {}),
    ...(matchedPlayer?.cognitiveOverrideRoleId
      ? { cognitiveOverrideRoleId: matchedPlayer.cognitiveOverrideRoleId }
      : {}),
    turns,
    suggestedText,
    eventInput,
    isSimpleQa,
    autoCommitEligible,
    needsByokPolish,
    truthHint,
    sourceSeqs,
    createdAt,
    updatedAt,
  }
}

/**
 * Filter and aggregate Storyteller <-> Player chat events into:
 * - `pendingCards`: grouped per `(phaseId, playerId)` with deterministic prefill & truth hint.
 * - `filteredChatter`: non-wraith filtered messages with salvageable raw text.
 * - `discardedWraithCount`: number of `[亡魂][` mirror messages discarded silently.
 *
 * Defaults `autoCommitSimpleQa` to `false` so no chat auto-commits unless opted in.
 */
export function aggregateChatTurnsToPendingCards(
  messages: readonly GrimoireBridgeStChatMessageEvent[],
  context: BridgeChatFilterContext,
  options?: AggregateChatTurnsOptions,
): AggregateChatTurnsResult {
  const locale = context.locale ?? getCurrentLocale()
  const autoCommitSimpleQa = options?.autoCommitSimpleQa ?? false
  const players =
    context.players ?? derivePlayerTimeline(context.match).latestPlayers
  const liveStatusSync =
    context.liveStatusSync ?? deriveLivePlayerStatuses(context.match)
  const nightOrder =
    context.nightOrder ??
    computeTableNightOrderRanks(
      players,
      context.match.script.roles,
      context.match.script.meta,
    )

  const sharedCtx: BridgeChatFilterContext = {
    ...context,
    players,
    liveStatusSync,
    nightOrder,
    locale,
  }

  const groupedTurns = new Map<
    string,
    {
      matchedPlayer?: EffectivePlayer
      playerId: string
      seatIndex?: number
      playerName: string
      turns: BridgeChatTurn[]
      seenSeqs: Set<number>
    }
  >()

  // Seed with existing cards in the same phase so incremental updates merge seamlessly.
  for (const card of options?.existingCards ?? []) {
    if (card.phaseId !== context.phase.id) continue
    const key = card.matchedPlayerId ?? card.playerId
    const matchedPlayer = players.find(
      (p) => p.id === (card.matchedPlayerId ?? card.playerId),
    )
    groupedTurns.set(key, {
      matchedPlayer,
      playerId: card.playerId,
      seatIndex: card.seatIndex,
      playerName: card.playerName,
      turns: [...card.turns],
      seenSeqs: new Set(card.turns.map((t) => t.seq)),
    })
  }

  const filteredChatter: BridgeFilteredChatterItem[] = []
  let discardedWraithCount = 0

  const sortedMessages = [...messages].sort((a, b) => a.seq - b.seq)
  const seenMsgSeqs = new Set<number>()

  for (const msg of sortedMessages) {
    if (seenMsgSeqs.has(msg.seq)) continue
    seenMsgSeqs.add(msg.seq)

    const cls = classifyBridgeChatMessage(msg, sharedCtx)
    if (cls.disposition === 'discard') {
      if (cls.reason === 'wraith_mirror') {
        discardedWraithCount += 1
      }
      continue
    }

    const matchedPlayer = cls.matchedPlayerId
      ? players.find((p) => p.id === cls.matchedPlayerId)
      : undefined
    const resolvedRoles = matchedPlayer
      ? resolveSeatRoles(matchedPlayer, context.match.script.roles, locale)
      : undefined
    const perceivedRole = resolvedRoles?.mainRole ?? resolvedRoles?.trueRole

    if (cls.disposition === 'filter' && cls.reason && cls.layer && cls.layer >= 2) {
      filteredChatter.push({
        id: `chatter:${context.phase.id}:${msg.seq}`,
        seq: msg.seq,
        phaseId: context.phase.id,
        playerId: msg.playerId,
        ...(matchedPlayer ? { matchedPlayerId: matchedPlayer.id } : {}),
        ...(matchedPlayer
          ? { seatIndex: matchedPlayer.seatIndex }
          : msg.seatIndex !== undefined
            ? { seatIndex: msg.seatIndex }
            : {}),
        playerName: matchedPlayer?.name ?? msg.playerName,
        ...(perceivedRole ? { roleId: perceivedRole.id } : {}),
        ...(perceivedRole
          ? { roleName: localizeRoleName(perceivedRole, locale) }
          : {}),
        direction: msg.direction,
        senderName: msg.senderName,
        text: msg.text,
        reason: cls.reason as Exclude<
          typeof cls.reason,
          'wraith_mirror' | 'empty'
        >,
        layer: cls.layer as 2 | 3 | 4,
        occurredAt: msg.occurredAt,
      })
      continue
    }

    const groupKey = matchedPlayer?.id ?? msg.playerId
    let group = groupedTurns.get(groupKey)
    if (!group) {
      group = {
        matchedPlayer,
        playerId: msg.playerId,
        seatIndex: matchedPlayer?.seatIndex ?? msg.seatIndex,
        playerName: matchedPlayer?.name ?? msg.playerName,
        turns: [],
        seenSeqs: new Set(),
      }
      groupedTurns.set(groupKey, group)
    }
    if (!group.seenSeqs.has(msg.seq)) {
      group.seenSeqs.add(msg.seq)
      group.turns.push({
        seq: msg.seq,
        direction: msg.direction,
        senderName: msg.senderName,
        text: msg.text,
        occurredAt: msg.occurredAt,
      })
    }
  }

  const pendingCards: BridgePendingCard[] = []
  for (const group of groupedTurns.values()) {
    group.turns.sort((a, b) => a.seq - b.seq)
    pendingCards.push(
      buildCardDraft({
        phase: context.phase,
        match: context.match,
        players,
        liveStatusSync,
        matchedPlayer: group.matchedPlayer,
        playerId: group.playerId,
        seatIndex: group.seatIndex,
        playerName: group.playerName,
        turns: group.turns,
        autoCommitSimpleQa,
        locale,
      }),
    )
  }

  pendingCards.sort(
    (a, b) =>
      (a.sourceSeqs[0] ?? 0) - (b.sourceSeqs[0] ?? 0) ||
      (a.seatIndex ?? 999) - (b.seatIndex ?? 999),
  )

  return {
    pendingCards,
    filteredChatter,
    discardedWraithCount,
  }
}
