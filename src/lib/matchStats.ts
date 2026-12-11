import {
  resolveMatchOutcome,
  type Match,
  type MatchOutcomeKind,
  type RoleDef,
} from '@/domain'
import { getCurrentLocale, tStatic, type AppLocale } from '@/i18n'
import { resolveSeatRoles } from './cognitiveOverride'
import {
  customAlignmentName,
  defaultAlignmentForFaction,
  normalizeCustomAlignmentLabel,
} from './customTextCompose'
import { deriveLivePlayerStatuses } from './playerStatusSync'
import { derivePlayerTimeline, type EffectivePlayer } from './playerTimeline'
import { localizeScriptName, localizeScriptRoles } from './roleLocalization'

export type StatsTimeRange = 'all' | '30d' | '90d' | 'year'
export type StatsOutcomeKind = MatchOutcomeKind | 'ongoing'

export interface StatsOutcomeInfo {
  kind: StatsOutcomeKind
  label: string
  customLabel?: string
}

export interface MatchStatsFilter {
  scriptName?: string
  timeRange: StatsTimeRange
  minGames: number
  nowMs?: number
}

export interface TrendPoint {
  matchId: string
  title: string
  scriptName: string
  dateLabel: string
  playedAt: string
  outcomeKind: StatsOutcomeKind
  outcomeLabel: string
  playerCount: number
  nightCount: number
  dayCount: number
  cumulativeGoodRate: number | null
  cumulativeEvilRate: number | null
  finishedIndex: number
}

export interface PlayerMatchHistoryItem {
  matchId: string
  title: string
  scriptName: string
  playedAt: string
  initialRole?: RoleDef
  finalRole?: RoleDef
  changedRole: boolean
  finalAlignment: 'good' | 'evil' | 'custom' | 'unknown'
  finalAlignmentLabel: string
  result: 'win' | 'loss' | 'draw' | 'ongoing'
  survived: boolean
  outcomeLabel: string
}

export interface PlayerRoleBreakdown {
  roleId: string
  role: RoleDef
  games: number
  decidedGames: number
  wins: number
  winRate: number | null
}

export interface PlayerStatRow {
  key: string
  displayName: string
  aliasesUsed: string[]
  games: number
  decidedGames: number
  wins: number
  losses: number
  draws: number
  ongoing: number
  winRate: number | null
  goodGames: number
  goodDecided: number
  goodWins: number
  goodWinRate: number | null
  evilGames: number
  evilDecided: number
  evilWins: number
  evilWinRate: number | null
  survivalCount: number
  survivalRate: number
  attendanceRate: number
  topRoles: PlayerRoleBreakdown[]
  allRoles: PlayerRoleBreakdown[]
  history: PlayerMatchHistoryItem[]
}

export interface ScriptStatRow {
  scriptName: string
  games: number
  finishedGames: number
  goodWins: number
  evilWins: number
  draws: number
  customWins: number
  ongoing: number
  goodWinRate: number | null
  evilWinRate: number | null
  avgPlayers: number
  avgNights: number
  avgDays: number
  lastPlayedAt: string
}

export interface RoleStatRow {
  roleId: string
  role: RoleDef
  games: number
  decidedGames: number
  wins: number
  losses: number
  winRate: number | null
  survivalCount: number
  survivalRate: number
  topPlayers: { displayName: string; count: number }[]
}

export interface MatchStatsSummary {
  totalMatches: number
  finishedMatches: number
  ongoingMatches: number
  goodWins: number
  evilWins: number
  draws: number
  customWins: number
  goodWinRate: number | null
  evilWinRate: number | null
  avgPlayers: number
  avgNights: number
  avgDays: number
  uniquePlayerCount: number
  uniqueScriptCount: number
  availableScripts: string[]
  allObservedPlayerNames: string[]
  trend: TrendPoint[]
  recentMatches: TrendPoint[]
  players: PlayerStatRow[]
  scripts: ScriptStatRow[]
  roles: RoleStatRow[]
}

interface EffectiveAlignmentInfo {
  kind: 'good' | 'evil' | 'custom' | 'unknown'
  label: string
}

interface PlayerAccumulator {
  key: string
  displayName: string
  latestPlayedMs: number
  aliasesUsed: Set<string>
  games: number
  decidedGames: number
  wins: number
  losses: number
  draws: number
  ongoing: number
  goodGames: number
  goodDecided: number
  goodWins: number
  evilGames: number
  evilDecided: number
  evilWins: number
  survivalCount: number
  roles: Map<string, { role: RoleDef; games: number; decidedGames: number; wins: number }>
  history: { sortMs: number; item: PlayerMatchHistoryItem }[]
}

interface ScriptAccumulator {
  scriptName: string
  games: number
  finishedGames: number
  goodWins: number
  evilWins: number
  draws: number
  customWins: number
  ongoing: number
  totalPlayers: number
  totalNights: number
  totalDays: number
  lastPlayedMs: number
  lastPlayedAt: string
}

interface RoleAccumulator {
  roleId: string
  role: RoleDef
  games: number
  decidedGames: number
  wins: number
  losses: number
  survivalCount: number
  playerCounts: Map<string, { displayName: string; count: number }>
}

const DAY_MS = 86_400_000

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase()
}

function resolveIdentity(
  rawName: string,
  aliasMap?: Readonly<Record<string, string>>,
  locale?: AppLocale,
): { key: string; displayName: string; rawTrimmed: string } {
  const lng = locale ?? getCurrentLocale()
  const rawTrimmed =
    rawName.trim() || (lng === 'en' ? 'Unnamed Player' : '未命名玩家')
  const baseKey = normalizeNameKey(rawTrimmed)
  if (!aliasMap) {
    return { key: baseKey, displayName: rawTrimmed, rawTrimmed }
  }
  const visited = new Set<string>([baseKey])
  let displayName = rawTrimmed
  let key = baseKey
  while (true) {
    const mapped = aliasMap[key]?.trim()
    if (!mapped) break
    const nextKey = normalizeNameKey(mapped)
    if (!nextKey || visited.has(nextKey)) break
    visited.add(nextKey)
    displayName = mapped
    key = nextKey
  }
  return { key, displayName, rawTrimmed }
}

function resolveMatchTimestamp(match: Match): { iso: string; ms: number } {
  const createdMs = Date.parse(match.createdAt)
  if (Number.isFinite(createdMs)) return { iso: match.createdAt, ms: createdMs }
  const updatedMs = Date.parse(match.updatedAt)
  if (Number.isFinite(updatedMs)) return { iso: match.updatedAt, ms: updatedMs }
  return { iso: match.createdAt || match.updatedAt || '', ms: 0 }
}

function formatShortDate(iso: string, ms: number): string {
  if (!ms) return iso.slice(0, 10) || '-'
  const d = new Date(ms)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${month}-${day}`
}

function resolveTimeCutoff(range: StatsTimeRange, nowMs: number): number | null {
  if (range === 'all') return null
  if (range === '30d') return nowMs - 30 * DAY_MS
  if (range === '90d') return nowMs - 90 * DAY_MS
  const nowDate = new Date(nowMs)
  return new Date(nowDate.getFullYear(), 0, 1).getTime()
}

function resolveEffectiveAlignment(
  player: EffectivePlayer,
  roleById: ReadonlyMap<string, RoleDef>,
  locale?: AppLocale,
): EffectiveAlignmentInfo {
  const lng = locale ?? getCurrentLocale()
  const goodLabel = lng === 'en' ? 'Good' : '善良阵营'
  const evilLabel = lng === 'en' ? 'Evil' : '邪恶阵营'
  const unknownLabel = lng === 'en' ? 'Unknown' : '未知'
  if (player.alignment === 'good') return { kind: 'good', label: goodLabel }
  if (player.alignment === 'evil') return { kind: 'evil', label: evilLabel }
  if (player.alignment) {
    const label = normalizeCustomAlignmentLabel(
      customAlignmentName(player.alignment) ?? '',
    )
    if (label) return { kind: 'custom', label }
  }
  const trueRole = resolveSeatRoles(player, roleById).trueRole
  const fallback = defaultAlignmentForFaction(trueRole?.faction)
  if (fallback === 'good') return { kind: 'good', label: goodLabel }
  if (fallback === 'evil') return { kind: 'evil', label: evilLabel }
  return { kind: 'unknown', label: unknownLabel }
}

function resolveStatsOutcome(
  match: Match,
  locale?: AppLocale,
): StatsOutcomeInfo {
  const lng = locale ?? getCurrentLocale()
  const derived = resolveMatchOutcome(match)
  if (!derived) {
    return {
      kind: 'ongoing',
      label: tStatic('common:outcomeBadge.ongoing', undefined, lng),
    }
  }
  if (derived.kind === 'good') {
    return {
      kind: 'good',
      label: tStatic('common:outcomeBadge.good', undefined, lng),
    }
  }
  if (derived.kind === 'evil') {
    return {
      kind: 'evil',
      label: tStatic('common:outcomeBadge.evil', undefined, lng),
    }
  }
  if (derived.kind === 'draw') {
    return { kind: 'draw', label: lng === 'en' ? 'Draw' : '平局' }
  }
  if (derived.kind === 'ended') {
    const endedFallback = tStatic('common:outcomeBadge.ended', undefined, lng)
    const note = lng === 'en' && derived.note === '已终止' ? endedFallback : derived.note
    return { kind: 'ended', label: note || endedFallback }
  }
  const normalizedCustom = normalizeCustomAlignmentLabel(
    derived.customLabel ?? derived.note ?? '',
  )
  return {
    kind: 'custom',
    label:
      lng === 'en'
        ? /win/i.test(normalizedCustom)
          ? normalizedCustom
          : tStatic('common:outcomeBadge.custom', { label: normalizedCustom }, lng)
        : normalizedCustom.endsWith('胜')
          ? normalizedCustom
          : `${normalizedCustom}胜`,
    customLabel: normalizedCustom,
  }
}

function evaluatePlayerResult(
  outcome: StatsOutcomeInfo,
  alignment: EffectiveAlignmentInfo,
): 'win' | 'loss' | 'draw' | 'ongoing' {
  if (outcome.kind === 'ongoing') return 'ongoing'
  if (outcome.kind === 'draw' || outcome.kind === 'ended') return 'draw'
  if (alignment.kind === 'unknown') return 'ongoing'
  if (outcome.kind === 'good') return alignment.kind === 'good' ? 'win' : 'loss'
  if (outcome.kind === 'evil') return alignment.kind === 'evil' ? 'win' : 'loss'
  return alignment.kind === 'custom' && alignment.label === outcome.customLabel
    ? 'win'
    : 'loss'
}

function computeRate(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null
}

function collectCatalogMetadata(
  matches: readonly Match[],
  locale?: AppLocale,
): {
  availableScripts: string[]
  allObservedPlayerNames: string[]
} {
  const lng = locale ?? getCurrentLocale()
  const sortLocale = lng === 'en' ? 'en' : 'zh-Hans-CN'
  const scriptCounts = new Map<string, number>()
  const playerNames = new Map<string, { name: string; latestMs: number }>()

  for (const match of matches) {
    const scriptName = localizeScriptName(match.script, lng).trim()
    if (scriptName) {
      scriptCounts.set(scriptName, (scriptCounts.get(scriptName) ?? 0) + 1)
    }
    const { ms } = resolveMatchTimestamp(match)
    for (const player of match.players) {
      const trimmed = player.name.trim()
      if (!trimmed) continue
      const key = normalizeNameKey(trimmed)
      const prev = playerNames.get(key)
      if (!prev || ms >= prev.latestMs) {
        playerNames.set(key, { name: trimmed, latestMs: ms })
      }
    }
  }

  const availableScripts = [...scriptCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], sortLocale))
    .map(([name]) => name)

  const allObservedPlayerNames = [...playerNames.values()]
    .sort((a, b) => a.name.localeCompare(b.name, sortLocale))
    .map((item) => item.name)

  return { availableScripts, allObservedPlayerNames }
}

function getOrCreatePlayerAcc(
  map: Map<string, PlayerAccumulator>,
  identity: { key: string; displayName: string; rawTrimmed: string },
  matchMs: number,
  aliasMap?: Readonly<Record<string, string>>,
): PlayerAccumulator {
  const existing = map.get(identity.key)
  if (existing) {
    existing.aliasesUsed.add(identity.rawTrimmed)
    const hasExplicitAlias = Boolean(
      aliasMap && aliasMap[normalizeNameKey(identity.rawTrimmed)],
    )
    if (!hasExplicitAlias && matchMs >= existing.latestPlayedMs) {
      existing.displayName = identity.displayName
      existing.latestPlayedMs = matchMs
    }
    return existing
  }
  const created: PlayerAccumulator = {
    key: identity.key,
    displayName: identity.displayName,
    latestPlayedMs: matchMs,
    aliasesUsed: new Set([identity.rawTrimmed]),
    games: 0,
    decidedGames: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    ongoing: 0,
    goodGames: 0,
    goodDecided: 0,
    goodWins: 0,
    evilGames: 0,
    evilDecided: 0,
    evilWins: 0,
    survivalCount: 0,
    roles: new Map(),
    history: [],
  }
  map.set(identity.key, created)
  return created
}

function getOrCreateScriptAcc(
  map: Map<string, ScriptAccumulator>,
  scriptName: string,
): ScriptAccumulator {
  const existing = map.get(scriptName)
  if (existing) return existing
  const created: ScriptAccumulator = {
    scriptName,
    games: 0,
    finishedGames: 0,
    goodWins: 0,
    evilWins: 0,
    draws: 0,
    customWins: 0,
    ongoing: 0,
    totalPlayers: 0,
    totalNights: 0,
    totalDays: 0,
    lastPlayedMs: -1,
    lastPlayedAt: '',
  }
  map.set(scriptName, created)
  return created
}

function getOrCreateRoleAcc(
  map: Map<string, RoleAccumulator>,
  role: RoleDef,
): RoleAccumulator {
  const existing = map.get(role.id)
  if (existing) {
    existing.role = role
    return existing
  }
  const created: RoleAccumulator = {
    roleId: role.id,
    role,
    games: 0,
    decidedGames: 0,
    wins: 0,
    losses: 0,
    survivalCount: 0,
    playerCounts: new Map(),
  }
  map.set(role.id, created)
  return created
}

function recordPlayerMatchParticipation(params: {
  match: Match
  outcome: StatsOutcomeInfo
  playedAt: string
  playedMs: number
  title: string
  scriptName: string
  playerAcc: PlayerAccumulator
  roleAccMap: Map<string, RoleAccumulator>
  initialRole: RoleDef | undefined
  finalRole: RoleDef | undefined
  alignment: EffectiveAlignmentInfo
  survived: boolean
}): void {
  const {
    match,
    outcome,
    playedAt,
    playedMs,
    title,
    scriptName,
    playerAcc,
    roleAccMap,
    initialRole,
    finalRole,
    alignment,
    survived,
  } = params
  const result = evaluatePlayerResult(outcome, alignment)

  playerAcc.games += 1
  if (survived) playerAcc.survivalCount += 1
  if (result === 'win' || result === 'loss') {
    playerAcc.decidedGames += 1
    if (result === 'win') playerAcc.wins += 1
    else playerAcc.losses += 1
  } else if (result === 'draw') {
    playerAcc.draws += 1
  } else {
    playerAcc.ongoing += 1
  }

  if (alignment.kind === 'good') {
    playerAcc.goodGames += 1
    if (result === 'win' || result === 'loss') {
      playerAcc.goodDecided += 1
      if (result === 'win') playerAcc.goodWins += 1
    }
  } else if (alignment.kind === 'evil') {
    playerAcc.evilGames += 1
    if (result === 'win' || result === 'loss') {
      playerAcc.evilDecided += 1
      if (result === 'win') playerAcc.evilWins += 1
    }
  }

  if (initialRole) {
    const pRole = playerAcc.roles.get(initialRole.id) ?? {
      role: initialRole,
      games: 0,
      decidedGames: 0,
      wins: 0,
    }
    pRole.role = initialRole
    pRole.games += 1
    if (result === 'win' || result === 'loss') {
      pRole.decidedGames += 1
      if (result === 'win') pRole.wins += 1
    }
    playerAcc.roles.set(initialRole.id, pRole)

    const roleAcc = getOrCreateRoleAcc(roleAccMap, initialRole)
    roleAcc.games += 1
    if (survived) roleAcc.survivalCount += 1
    if (result === 'win') {
      roleAcc.decidedGames += 1
      roleAcc.wins += 1
    } else if (result === 'loss') {
      roleAcc.decidedGames += 1
      roleAcc.losses += 1
    }
    const holder = roleAcc.playerCounts.get(playerAcc.key) ?? {
      displayName: playerAcc.displayName,
      count: 0,
    }
    holder.displayName = playerAcc.displayName
    holder.count += 1
    roleAcc.playerCounts.set(playerAcc.key, holder)
  }

  playerAcc.history.push({
    sortMs: playedMs,
    item: {
      matchId: match.id,
      title,
      scriptName,
      playedAt,
      initialRole,
      finalRole,
      changedRole: Boolean(
        initialRole && finalRole && initialRole.id !== finalRole.id,
      ),
      finalAlignment: alignment.kind,
      finalAlignmentLabel: alignment.label,
      result,
      survived,
      outcomeLabel: outcome.label,
    },
  })
}

function finalizePlayers(
  map: Map<string, PlayerAccumulator>,
  totalFilteredMatches: number,
  minGames: number,
): PlayerStatRow[] {
  const rows: PlayerStatRow[] = []

  for (const acc of map.values()) {
    if (acc.games < minGames) continue
    const allRoles: PlayerRoleBreakdown[] = [...acc.roles.entries()]
      .map(([roleId, r]) => ({
        roleId,
        role: r.role,
        games: r.games,
        decidedGames: r.decidedGames,
        wins: r.wins,
        winRate: computeRate(r.wins, r.decidedGames),
      }))
      .sort(
        (a, b) =>
          b.games - a.games ||
          (b.winRate ?? -1) - (a.winRate ?? -1) ||
          a.role.name.localeCompare(b.role.name, 'zh-Hans-CN'),
      )

    const history = acc.history
      .slice()
      .sort((a, b) => b.sortMs - a.sortMs)
      .map((entry) => entry.item)

    const aliasesUsed = [...acc.aliasesUsed].sort((a, b) =>
      a.localeCompare(b, 'zh-Hans-CN'),
    )

    rows.push({
      key: acc.key,
      displayName: acc.displayName,
      aliasesUsed,
      games: acc.games,
      decidedGames: acc.decidedGames,
      wins: acc.wins,
      losses: acc.losses,
      draws: acc.draws,
      ongoing: acc.ongoing,
      winRate: computeRate(acc.wins, acc.decidedGames),
      goodGames: acc.goodGames,
      goodDecided: acc.goodDecided,
      goodWins: acc.goodWins,
      goodWinRate: computeRate(acc.goodWins, acc.goodDecided),
      evilGames: acc.evilGames,
      evilDecided: acc.evilDecided,
      evilWins: acc.evilWins,
      evilWinRate: computeRate(acc.evilWins, acc.evilDecided),
      survivalCount: acc.survivalCount,
      survivalRate: acc.games > 0 ? acc.survivalCount / acc.games : 0,
      attendanceRate:
        totalFilteredMatches > 0 ? acc.games / totalFilteredMatches : 0,
      topRoles: allRoles.slice(0, 3),
      allRoles,
      history,
    })
  }

  return rows.sort(
    (a, b) =>
      b.games - a.games ||
      (b.winRate ?? -1) - (a.winRate ?? -1) ||
      a.displayName.localeCompare(b.displayName, 'zh-Hans-CN'),
  )
}

function finalizeScripts(map: Map<string, ScriptAccumulator>): ScriptStatRow[] {
  return [...map.values()]
    .map((acc) => {
      const binaryTotal = acc.goodWins + acc.evilWins
      return {
        scriptName: acc.scriptName,
        games: acc.games,
        finishedGames: acc.finishedGames,
        goodWins: acc.goodWins,
        evilWins: acc.evilWins,
        draws: acc.draws,
        customWins: acc.customWins,
        ongoing: acc.ongoing,
        goodWinRate: computeRate(acc.goodWins, binaryTotal),
        evilWinRate: computeRate(acc.evilWins, binaryTotal),
        avgPlayers: acc.games > 0 ? acc.totalPlayers / acc.games : 0,
        avgNights: acc.games > 0 ? acc.totalNights / acc.games : 0,
        avgDays: acc.games > 0 ? acc.totalDays / acc.games : 0,
        lastPlayedAt: acc.lastPlayedAt,
      }
    })
    .sort(
      (a, b) =>
        b.games - a.games ||
        a.scriptName.localeCompare(b.scriptName, 'zh-Hans-CN'),
    )
}

function finalizeRoles(
  map: Map<string, RoleAccumulator>,
  minGames: number,
): RoleStatRow[] {
  const rows: RoleStatRow[] = []
  for (const acc of map.values()) {
    if (acc.games < minGames) continue
    const topPlayers = [...acc.playerCounts.values()]
      .sort(
        (a, b) =>
          b.count - a.count ||
          a.displayName.localeCompare(b.displayName, 'zh-Hans-CN'),
      )
      .slice(0, 2)

    rows.push({
      roleId: acc.roleId,
      role: acc.role,
      games: acc.games,
      decidedGames: acc.decidedGames,
      wins: acc.wins,
      losses: acc.losses,
      winRate: computeRate(acc.wins, acc.decidedGames),
      survivalCount: acc.survivalCount,
      survivalRate: acc.games > 0 ? acc.survivalCount / acc.games : 0,
      topPlayers,
    })
  }
  return rows.sort(
    (a, b) =>
      b.games - a.games ||
      (b.winRate ?? -1) - (a.winRate ?? -1) ||
      a.role.name.localeCompare(b.role.name, 'zh-Hans-CN'),
  )
}

/**
 * Pure aggregation engine powering `/stats` and the home summary card.
 * Enforces:
 * - Player win/loss by final true alignment (`derivePlayerTimeline`)
 * - Role appearance & win/survival rate by initial true role (`resolveSeatRoles`)
 * - Unfinished (`ongoing`) & `draw` matches excluded from win-rate denominators
 */
export function computeMatchStats(
  matches: readonly Match[],
  filter: MatchStatsFilter,
  aliasMap?: Readonly<Record<string, string>>,
  locale?: AppLocale,
): MatchStatsSummary {
  const lng = locale ?? getCurrentLocale()
  const nowMs = filter.nowMs ?? Date.now()
  const cutoffMs = resolveTimeCutoff(filter.timeRange, nowMs)
  const { availableScripts, allObservedPlayerNames } =
    collectCatalogMetadata(matches, lng)

  const filtered = matches
    .map((match) => ({ match, ...resolveMatchTimestamp(match) }))
    .filter(({ match, ms }) => {
      if (filter.scriptName) {
        const localized = localizeScriptName(match.script, lng)
        if (localized !== filter.scriptName && match.script.name !== filter.scriptName) {
          return false
        }
      }
      if (cutoffMs !== null && ms < cutoffMs) return false
      return true
    })
    .sort((a, b) => a.ms - b.ms)

  const playerAccMap = new Map<string, PlayerAccumulator>()
  const scriptAccMap = new Map<string, ScriptAccumulator>()
  const roleAccMap = new Map<string, RoleAccumulator>()

  let finishedMatches = 0
  let ongoingMatches = 0
  let goodWins = 0
  let evilWins = 0
  let draws = 0
  let customWins = 0
  let totalPlayers = 0
  let totalNights = 0
  let totalDays = 0

  let cumGoodWins = 0
  let cumEvilWins = 0
  let finishedIndex = 0
  const trend: TrendPoint[] = []
  const recentCandidates: { sortMs: number; point: TrendPoint }[] = []

  for (const { match, iso, ms } of filtered) {
    const outcome = resolveStatsOutcome(match, lng)
    const scriptName =
      localizeScriptName(match.script, lng).trim() ||
      (lng === 'en' ? 'Unnamed Script' : '未命名剧本')
    const title = match.title?.trim() || scriptName
    const nightCount = match.phases.filter((p) => p.kind === 'night').length
    const dayCount = match.phases.filter((p) => p.kind === 'day').length
    const playerCount = match.players.length

    totalPlayers += playerCount
    totalNights += nightCount
    totalDays += dayCount

    const scriptAcc = getOrCreateScriptAcc(scriptAccMap, scriptName)
    scriptAcc.games += 1
    scriptAcc.totalPlayers += playerCount
    scriptAcc.totalNights += nightCount
    scriptAcc.totalDays += dayCount
    if (ms >= scriptAcc.lastPlayedMs) {
      scriptAcc.lastPlayedMs = ms
      scriptAcc.lastPlayedAt = iso
    }

    if (outcome.kind === 'ongoing') {
      ongoingMatches += 1
      scriptAcc.ongoing += 1
    } else {
      finishedMatches += 1
      scriptAcc.finishedGames += 1
      if (outcome.kind === 'good') {
        goodWins += 1
        cumGoodWins += 1
        scriptAcc.goodWins += 1
      } else if (outcome.kind === 'evil') {
        evilWins += 1
        cumEvilWins += 1
        scriptAcc.evilWins += 1
      } else if (outcome.kind === 'draw' || outcome.kind === 'ended') {
        draws += 1
        scriptAcc.draws += 1
      } else {
        customWins += 1
        scriptAcc.customWins += 1
      }
      finishedIndex += 1
      const cumBinary = cumGoodWins + cumEvilWins
      trend.push({
        matchId: match.id,
        title,
        scriptName,
        dateLabel: formatShortDate(iso, ms),
        playedAt: iso,
        outcomeKind: outcome.kind,
        outcomeLabel: outcome.label,
        playerCount,
        nightCount,
        dayCount,
        cumulativeGoodRate: computeRate(cumGoodWins, cumBinary),
        cumulativeEvilRate: computeRate(cumEvilWins, cumBinary),
        finishedIndex,
      })
    }

    recentCandidates.push({
      sortMs: ms,
      point: {
        matchId: match.id,
        title,
        scriptName,
        dateLabel: formatShortDate(iso, ms),
        playedAt: iso,
        outcomeKind: outcome.kind,
        outcomeLabel: outcome.label,
        playerCount,
        nightCount,
        dayCount,
        cumulativeGoodRate: null,
        cumulativeEvilRate: null,
        finishedIndex,
      },
    })

    const timeline = derivePlayerTimeline(match)
    const statusSync = deriveLivePlayerStatuses(match, timeline)
    const localizedRoles = localizeScriptRoles(match.script.roles, lng)
    const roleById = new Map(localizedRoles.map((r) => [r.id, r]))
    const initialById = new Map(timeline.initialPlayers.map((p) => [p.id, p]))
    const latestById = new Map(timeline.latestPlayers.map((p) => [p.id, p]))

    for (const seat of match.players) {
      const identity = resolveIdentity(seat.name, aliasMap, lng)
      const playerAcc = getOrCreatePlayerAcc(
        playerAccMap,
        identity,
        ms,
        aliasMap,
      )
      const initialPlayer = initialById.get(seat.id) ?? seat
      const latestPlayer = latestById.get(seat.id) ?? seat
      const initialRole = resolveSeatRoles(initialPlayer, roleById, lng).trueRole
      const finalRole = resolveSeatRoles(latestPlayer, roleById, lng).trueRole
      const alignment = resolveEffectiveAlignment(latestPlayer, roleById, lng)
      const survived = !(statusSync.byPlayerId.get(seat.id)?.dead ?? false)

      recordPlayerMatchParticipation({
        match,
        outcome,
        playedAt: iso,
        playedMs: ms,
        title,
        scriptName,
        playerAcc,
        roleAccMap,
        initialRole,
        finalRole,
        alignment,
        survived,
      })
    }
  }

  const binaryTotal = goodWins + evilWins
  const totalMatches = filtered.length
  const minGames = Math.max(1, Math.floor(filter.minGames))
  const players = finalizePlayers(playerAccMap, totalMatches, minGames)
  const scripts = finalizeScripts(scriptAccMap)
  const roles = finalizeRoles(roleAccMap, minGames)
  const recentMatches = recentCandidates
    .sort((a, b) => b.sortMs - a.sortMs)
    .slice(0, 8)
    .map((item) => item.point)

  return {
    totalMatches,
    finishedMatches,
    ongoingMatches,
    goodWins,
    evilWins,
    draws,
    customWins,
    goodWinRate: computeRate(goodWins, binaryTotal),
    evilWinRate: computeRate(evilWins, binaryTotal),
    avgPlayers: totalMatches > 0 ? totalPlayers / totalMatches : 0,
    avgNights: totalMatches > 0 ? totalNights / totalMatches : 0,
    avgDays: totalMatches > 0 ? totalDays / totalMatches : 0,
    uniquePlayerCount: playerAccMap.size,
    uniqueScriptCount: scriptAccMap.size,
    availableScripts,
    allObservedPlayerNames,
    trend,
    recentMatches,
    players,
    scripts,
    roles,
  }
}
