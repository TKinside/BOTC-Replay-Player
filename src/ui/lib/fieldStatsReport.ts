import type { FactionId, Match } from '@/domain'
import {
  defaultAlignmentForFaction,
  parseLogText,
  playerMentionToken,
  stripTextColorMarkup,
  type PlayerAlignment,
} from '@/lib/customTextCompose'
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
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      if (seg.kind !== 'player') continue

      const next = segments[i + 1]
      if (next?.kind !== 'text') continue
      const trimmed = next.value.replace(/^\s+/, '')

      if (trimmed.startsWith('死亡了') || trimmed.startsWith('死于处决')) {
        changes.push({ playerId: seg.player.id, alive: false })
        continue
      }

      if (
        trimmed.startsWith('被处决') &&
        !/^被处决\s*[，,]?\s*但/.test(trimmed)
      ) {
        changes.push({ playerId: seg.player.id, alive: false })
        continue
      }

      if (trimmed.startsWith('复活了')) {
        changes.push({ playerId: seg.player.id, alive: true })
        continue
      }

      // Target-bearing templates: `@#p1因@#p2的能力而死亡(了)`, `@#p1代替@#p2死亡(了)`, `@#p1因@#p2的能力而复活(了)`
      const afterPlayer = segments[i + 2]
      const afterText = segments[i + 3]
      if (afterPlayer?.kind === 'player' && afterText?.kind === 'text') {
        const tail = afterText.value.replace(/^\s+/, '')
        if (trimmed === '因') {
          if (tail.startsWith('的能力而死亡')) {
            changes.push({ playerId: seg.player.id, alive: false })
            i += 3
            continue
          }
          if (tail.startsWith('的能力而复活')) {
            changes.push({ playerId: seg.player.id, alive: true })
            i += 3
            continue
          }
        }
        if (trimmed === '代替' && tail.startsWith('死亡')) {
          changes.push({ playerId: seg.player.id, alive: false })
          i += 3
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

export type FieldStatsReportOptionId =
  | 'last-night-death-revive'
  | 'alive-count'
  | 'alive-players'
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
    case 'faction-summary':
      return buildFieldStatsReport(match, players)
  }
}
