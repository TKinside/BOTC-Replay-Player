import type { FactionId, Match } from '@/domain'
import {
  defaultAlignmentForFaction,
  parseLogText,
  playerMentionToken,
  stripTextColorMarkup,
  type PlayerAlignment,
} from '@/lib/customTextCompose'
import { resolveSubjectClauses } from '@/lib/logSubjectParse'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
  type PlayerTimeline,
} from '@/lib/playerTimeline'
import { FACTION_LABEL } from './factionColor'

function resolveEffectivePlayers(
  match: Match,
  players?: readonly EffectivePlayer[],
): EffectivePlayer[] {
  const source = players ?? derivePlayerTimeline(match).latestPlayers
  return source.slice().sort((a, b) => a.seatIndex - b.seatIndex)
}

function roleFaction(
  match: Match,
  player: EffectivePlayer,
): FactionId | undefined {
  if (!player.roleId) return undefined
  return match.script.roles.find((r) => r.id === player.roleId)?.faction
}

function effectiveAlignment(
  match: Match,
  player: EffectivePlayer,
): PlayerAlignment | undefined {
  if (player.alignment) return player.alignment
  return defaultAlignmentForFaction(roleFaction(match, player))
}

/** Player refs for log insertion — `@#id` so preview/log can show icon + name(role). */
function refsForFactions(
  match: Match,
  factions: FactionId[],
  players?: readonly EffectivePlayer[],
): string[] {
  return resolveEffectivePlayers(match, players)
    .filter((p) => {
      const f = roleFaction(match, p)
      return f != null && factions.includes(f)
    })
    .map((p) => playerMentionToken(p.id))
}

function namesForFactions(
  match: Match,
  factions: FactionId[],
  players?: readonly EffectivePlayer[],
): string[] {
  return resolveEffectivePlayers(match, players)
    .filter((p) => {
      const f = roleFaction(match, p)
      return f != null && factions.includes(f)
    })
    .map((p) => p.name)
}

function refsForAlignment(
  match: Match,
  alignment: 'good' | 'evil',
  players?: readonly EffectivePlayer[],
): string[] {
  return resolveEffectivePlayers(match, players)
    .filter((p) => effectiveAlignment(match, p) === alignment)
    .map((p) => playerMentionToken(p.id))
}

function namesForAlignment(
  match: Match,
  alignment: 'good' | 'evil',
  players?: readonly EffectivePlayer[],
): string[] {
  return resolveEffectivePlayers(match, players)
    .filter((p) => effectiveAlignment(match, p) === alignment)
    .map((p) => p.name)
}

/** Mini-program-style on-table stats blurb for log insertion. */
export function buildFieldStatsReport(
  match: Match,
  players?: readonly EffectivePlayer[],
): string {
  const effective = resolveEffectivePlayers(match, players)
  const total = effective.length
  if (total === 0) return '场上尚无玩家。'

  const assigned = effective.filter((p) => p.roleId).length
  const lines: string[] = [
    `场上 ${total} 人，已指派 ${assigned} 人，未指派 ${total - assigned} 人。`,
  ]

  for (const faction of [
    'townsfolk',
    'outsider',
    'minion',
    'demon',
  ] as FactionId[]) {
    const refs = refsForFactions(match, [faction], effective)
    if (refs.length === 0) continue
    lines.push(
      `${FACTION_LABEL[faction]}（${refs.length}人）：${refs.join('、')}。`,
    )
  }

  const travelers = refsForFactions(match, ['traveler'], effective)
  if (travelers.length > 0) {
    lines.push(`旅人（${travelers.length}人）：${travelers.join('、')}。`)
  }

  return lines.join('')
}

export function townsfolkNames(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return namesForFactions(match, ['townsfolk'], players)
}

export function minionNames(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return namesForFactions(match, ['minion'], players)
}

export function goodCampNames(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return namesForAlignment(match, 'good', players)
}

export function evilCampNames(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return namesForAlignment(match, 'evil', players)
}

export function allPlayerNames(match: Match): string[] {
  return match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((p) => p.name)
}

/** Token refs for every seated player (log-safe). */
export function allPlayerRefs(match: Match): string[] {
  return match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((p) => playerMentionToken(p.id))
}

export function townsfolkRefs(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return refsForFactions(match, ['townsfolk'], players)
}

export function outsiderRefs(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return refsForFactions(match, ['outsider'], players)
}

export function minionRefs(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return refsForFactions(match, ['minion'], players)
}

export function demonRefs(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return refsForFactions(match, ['demon'], players)
}

export function goodCampRefs(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return refsForAlignment(match, 'good', players)
}

export function evilCampRefs(
  match: Match,
  players?: readonly EffectivePlayer[],
): string[] {
  return refsForAlignment(match, 'evil', players)
}

export type LifeStateChange = {
  playerId: string
  alive: boolean
}

/**
 * Extract death / revival transitions from an event's log text (and structured typeId).
 * Explicitly ignores non-death records such as「不会死亡」「被处决，但不会死亡」.
 */
export function extractLifeStateChanges(
  event: Pick<Match['events'][number], 'typeId' | 'text' | 'actorPlayerIds' | 'targetPlayerIds'>,
  ctx: {
    roles: Match['script']['roles']
    players: readonly EffectivePlayer[]
  },
): LifeStateChange[] {
  const changes: LifeStateChange[] = []

  const plainText = event.text ? stripTextColorMarkup(event.text) : ''
  if (plainText && !plainText.trim().startsWith('昨晚')) {
    const segments = parseLogText(plainText, ctx)
    const clauses = resolveSubjectClauses(segments, ctx.roles, ctx.players)

    for (const clause of clauses) {
      if (clause.isClaimedAction) continue

      const trimmed = clause.predicateText.replace(/^\s+/, '')
      if (!trimmed) continue

      // Substitute death: `@#p1代替@#p2死亡(了)`
      const afterPlayer = segments[clause.predicateSegIndex + 1]
      const afterText = segments[clause.predicateSegIndex + 2]
      if (
        trimmed === '代替' &&
        afterPlayer?.kind === 'player' &&
        afterText?.kind === 'text' &&
        afterText.value.replace(/^\s+/, '').startsWith('死亡')
      ) {
        for (const pid of clause.playerIds) {
          changes.push({ playerId: pid, alive: false })
        }
        continue
      }

      const sentence = trimmed.split(/[。！？\n]/)[0] ?? trimmed
      const head = sentence.split(/[，,；;]/)[0] ?? sentence
      const executedNoDeath = /^被处决\s*[，,]?\s*但/.test(trimmed)
      if (
        !executedNoDeath &&
        !/(?:不会死亡|没有死亡|未死亡|免于死亡|未死)/.test(head)
      ) {
        if (
          /^(?:再次|又)?(?:死亡了|死于处决了?|被处决了?|死亡(?:$|[\s：:(（]))/.test(
            head,
          )
        ) {
          for (const pid of clause.playerIds) {
            changes.push({ playerId: pid, alive: false })
          }
          continue
        }
        if (/^(?:再次|又)?复活/.test(head)) {
          for (const pid of clause.playerIds) {
            changes.push({ playerId: pid, alive: true })
          }
          continue
        }
      }
    }
  }

  if (changes.length === 0) {
    if (event.typeId === 'death' || event.typeId === 'execute') {
      for (const pid of event.targetPlayerIds ?? event.actorPlayerIds ?? []) {
        changes.push({ playerId: pid, alive: false })
      }
    } else if (event.typeId === 'revive') {
      for (const pid of event.targetPlayerIds ?? event.actorPlayerIds ?? []) {
        changes.push({ playerId: pid, alive: true })
      }
    }
  }

  return changes
}

/**
 * Derive each player's alive status chronologically up through `upToPhaseId`
 * (inclusive; defaults to the end of the match).
 */
export function deriveAlivePlayerIds(
  match: Match,
  upToPhaseId?: string,
): Set<string> {
  const alive = new Set(match.players.map((p) => p.id))
  const timeline = derivePlayerTimeline(match)

  const stopIdx = upToPhaseId
    ? match.phases.findIndex((p) => p.id === upToPhaseId)
    : match.phases.length - 1
  const phasesToScan =
    stopIdx >= 0 ? match.phases.slice(0, stopIdx + 1) : match.phases

  for (const phase of phasesToScan) {
    const phaseEvents = match.events.filter((e) => e.phaseId === phase.id)
    for (const event of phaseEvents) {
      const players =
        timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers
      for (const change of extractLifeStateChanges(event, {
        roles: match.script.roles,
        players,
      })) {
        if (change.alive) alive.add(change.playerId)
        else alive.delete(change.playerId)
      }
    }
  }

  return alive
}

/** Count unique net deaths recorded inside a single phase, reusing extractLifeStateChanges. */
export function countPhaseDeaths(
  match: Match,
  phaseId: string,
  timeline?: PlayerTimeline,
): number {
  const resolvedTimeline = timeline ?? derivePlayerTimeline(match)
  const deadInPhase = new Set<string>()

  for (const event of match.events) {
    if (event.phaseId !== phaseId) continue
    const players =
      resolvedTimeline.playersBeforeEvent.get(event.id) ??
      resolvedTimeline.initialPlayers
    for (const change of extractLifeStateChanges(event, {
      roles: match.script.roles,
      players,
    })) {
      if (change.alive) {
        deadInPhase.delete(change.playerId)
      } else {
        deadInPhase.add(change.playerId)
      }
    }
  }

  return deadInPhase.size
}

export interface PhaseVoteRecord {
  voterIds: string[]
  nomineeId?: string
  nomineeStoryteller?: boolean
  votes?: number
  hiddenInText?: boolean
}

export function readEventVoteRecords(
  event: Pick<Match['events'][number], 'payload'>,
): PhaseVoteRecord[] {
  const raw = event.payload?.voteRecords
  if (!Array.isArray(raw)) return []
  const out: PhaseVoteRecord[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (!Array.isArray(rec.voterIds)) continue
    const voterIds = rec.voterIds.filter(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    )
    if (voterIds.length === 0) continue
    out.push({
      voterIds,
      ...(typeof rec.nomineeId === 'string' ? { nomineeId: rec.nomineeId } : {}),
      ...(rec.nomineeStoryteller === true ? { nomineeStoryteller: true } : {}),
      ...(typeof rec.votes === 'number' && Number.isFinite(rec.votes)
        ? { votes: Math.trunc(rec.votes) }
        : {}),
      ...(rec.hiddenInText === true ? { hiddenInText: true } : {}),
    })
  }
  return out
}

/**
 * Collect all unique player IDs who voted during `phaseId` (in seat order),
 * combining:
 * 1. Structured `event.payload.voteRecords` (both visible and stats-only modes)
 * 2. Nomination voter lists in text (`投票：@#p1、@#p2`)
 * 3. Standalone non-claimed `投了票` records
 */
export function extractPhaseVotedPlayerIds(
  match: Match,
  phaseId?: string,
): string[] {
  const targetPhaseId =
    phaseId ?? match.phases[match.phases.length - 1]?.id
  if (!targetPhaseId) return []

  const validPlayerIds = new Set(match.players.map((p) => p.id))
  const votedIds = new Set<string>()
  const timeline = derivePlayerTimeline(match)

  for (const event of match.events) {
    if (event.phaseId !== targetPhaseId) continue

    for (const rec of readEventVoteRecords(event)) {
      for (const id of rec.voterIds) {
        if (validPlayerIds.has(id)) votedIds.add(id)
      }
    }

    const rawText = event.text ? stripTextColorMarkup(event.text).trim() : ''
    if (!rawText) continue
    // Ignore previously inserted「今日投票玩家…」summary lines to avoid circular self-counting.
    if (/^今日投票玩家/.test(rawText)) continue

    const players =
      timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers

    // Parse inline nomination voter lists: `投票：@#p1、@#p2` (up to closing paren or sentence break)
    const voterListRe = /投票[：:]\s*([^）)。（。\n]+)/g
    for (const m of rawText.matchAll(voterListRe)) {
      const listChunk = m[1]
      if (!listChunk) continue
      const segs = parseLogText(listChunk, {
        roles: match.script.roles,
        players,
      })
      for (const seg of segs) {
        if (seg.kind === 'player' && validPlayerIds.has(seg.player.id)) {
          votedIds.add(seg.player.id)
        }
      }
    }

    // Parse standalone non-claimed `投了票` clauses
    const segs = parseLogText(rawText, {
      roles: match.script.roles,
      players,
    })
    const clauses = resolveSubjectClauses(segs, match.script.roles, players)
    for (const clause of clauses) {
      if (clause.isClaimedAction) continue
      const head = clause.predicateText.replace(/^\s+/, '')
      if (/^投了票(?:$|[，,。；;！!？?\s（(])/.test(head)) {
        for (const pid of clause.playerIds) {
          if (validPlayerIds.has(pid)) votedIds.add(pid)
        }
      }
    }
  }

  return match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((p) => p.id)
    .filter((id) => votedIds.has(id))
}

/** Format the「今日投票」report snippet from a set of voter player IDs in seat order. */
export function buildTodayVotesReport(
  voterIds: readonly string[],
  match: Match,
): string {
  const picked = new Set(voterIds)
  const orderedRefs = match.players
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .filter((p) => picked.has(p.id))
    .map((p) => playerMentionToken(p.id))

  if (orderedRefs.length === 0) {
    return '今日无人投票'
  }
  return `今日投票玩家（共${orderedRefs.length}人）：${orderedRefs.join('、')}`
}

export type FieldStatsReportOptionId =
  | 'last-night-death-revive'
  | 'alive-count'
  | 'alive-players'
  | 'today-votes'
  | 'faction-summary'

export type FieldStatsReportOption = {
  id: FieldStatsReportOptionId
  label: string
}

/**
 * Sub-options for「插入场上信息统计报告」.
 * First three labels match the WeChat mini-program reference screenshot.
 */
export const FIELD_STATS_REPORT_OPTIONS: FieldStatsReportOption[] = [
  {
    id: 'last-night-death-revive',
    label: '汇报上个夜晚的死亡/复活情况',
  },
  {
    id: 'alive-count',
    label: '汇报当前场上存活玩家的数量',
  },
  {
    id: 'alive-players',
    label: '列出当前场上的存活玩家',
  },
  {
    id: 'today-votes',
    label: '今日投票（统计本阶段投票玩家）',
  },
  {
    id: 'faction-summary',
    label: '汇总当前座位与阵营人数',
  },
]

/** Summarize deaths and revivals from the most recent night phase up to `currentPhaseId`. */
export function buildLastNightDeathReviveReport(
  match: Match,
  currentPhaseId?: string,
): string {
  const curIdx = currentPhaseId
    ? match.phases.findIndex((p) => p.id === currentPhaseId)
    : match.phases.length - 1
  const searchEnd = curIdx >= 0 ? curIdx : match.phases.length - 1

  let targetNightPhase = undefined
  for (let i = searchEnd; i >= 0; i--) {
    const candidate = match.phases[i]
    if (candidate?.kind === 'night') {
      targetNightPhase = candidate
      break
    }
  }

  if (!targetNightPhase) {
    return '尚未经历夜晚阶段，暂无昨夜死亡/复活情况'
  }

  const timeline = derivePlayerTimeline(match)
  const diedIds: string[] = []
  const revivedIds: string[] = []

  const nightEvents = match.events.filter(
    (e) => e.phaseId === targetNightPhase.id,
  )
  for (const event of nightEvents) {
    const players =
      timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers
    for (const change of extractLifeStateChanges(event, {
      roles: match.script.roles,
      players,
    })) {
      if (!change.alive) {
        if (!diedIds.includes(change.playerId)) diedIds.push(change.playerId)
      } else {
        if (!revivedIds.includes(change.playerId))
          revivedIds.push(change.playerId)
      }
    }
  }

  const diedRefs = diedIds.map(playerMentionToken)
  const revivedRefs = revivedIds.map(playerMentionToken)

  if (diedRefs.length === 0 && revivedRefs.length === 0) {
    return '昨晚平安夜，无人死亡'
  }
  if (diedRefs.length > 0 && revivedRefs.length === 0) {
    return `昨晚${diedRefs.join('、')}死亡了`
  }
  if (diedRefs.length === 0 && revivedRefs.length > 0) {
    return `昨晚无人死亡，${revivedRefs.join('、')}复活了`
  }
  return `昨晚${diedRefs.join('、')}死亡了，${revivedRefs.join('、')}复活了`
}

/** Report the number of currently alive players as of `currentPhaseId`. */
export function buildAliveCountReport(
  match: Match,
  currentPhaseId?: string,
): string {
  const total = match.players.length
  if (total === 0) return '当前场上尚无玩家'

  const aliveIds = deriveAlivePlayerIds(match, currentPhaseId)
  const aliveCount = aliveIds.size
  const deadCount = total - aliveCount

  if (deadCount === 0) {
    return `当前场上共有 ${aliveCount} 名玩家存活（全员存活）`
  }
  return `当前场上共有 ${aliveCount} 名玩家存活（共 ${total} 人，${deadCount} 人已死亡）`
}

/** List all currently alive players in seat order as of `currentPhaseId`. */
export function buildAlivePlayersListReport(
  match: Match,
  currentPhaseId?: string,
): string {
  const sorted = match.players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  if (sorted.length === 0) return '当前场上尚无玩家'

  const aliveIds = deriveAlivePlayerIds(match, currentPhaseId)
  const aliveRefs = sorted
    .filter((p) => aliveIds.has(p.id))
    .map((p) => playerMentionToken(p.id))

  if (aliveRefs.length === 0) {
    return '当前场上已无存活玩家'
  }
  return `当前场上存活玩家（${aliveRefs.length}人）：${aliveRefs.join('、')}`
}

/** Build the log snippet for a「插入场上信息统计报告」sub-option. */
export function composeFieldStatsReportOption(
  optionId: FieldStatsReportOptionId,
  match: Match,
  currentPhaseId?: string,
  players?: readonly EffectivePlayer[],
): string {
  switch (optionId) {
    case 'last-night-death-revive':
      return buildLastNightDeathReviveReport(match, currentPhaseId)
    case 'alive-count':
      return buildAliveCountReport(match, currentPhaseId)
    case 'alive-players':
      return buildAlivePlayersListReport(match, currentPhaseId)
    case 'today-votes':
      return buildTodayVotesReport(
        extractPhaseVotedPlayerIds(match, currentPhaseId),
        match,
      )
    case 'faction-summary':
      return buildFieldStatsReport(match, players)
  }
}
