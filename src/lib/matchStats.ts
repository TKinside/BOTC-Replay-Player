import {
  readMatchPlayerAwards,
  resolveMatchOutcome,
  type AwardToneId,
  type CustomAwardDef,
  type Match,
  type MatchOutcomeKind,
  type RoleDef,
  type SavedCustomScript,
} from '@/domain'
import { resolveMatchAwardDisplay } from './customAwards'
import { getCurrentLocale, tStatic, type AppLocale } from '@/i18n'
import { resolveSeatRoles } from './cognitiveOverride'
import {
  customAlignmentName,
  defaultAlignmentForFaction,
  normalizeCustomAlignmentLabel,
} from './customTextCompose'
import { deriveLivePlayerStatuses } from './playerStatusSync'
import { derivePlayerTimeline, type EffectivePlayer } from './playerTimeline'
import {
  getOfficialRoleChineseMeta,
  getOfficialRoleEnglishOverlay,
  isOfficialRoleUnmodifiedName,
  localizeScriptName,
  localizeScriptRoles,
} from './roleLocalization'
import {
  computeScriptContentFingerprint,
  formatScriptNameWithVersion,
  getSavedScriptContentHash,
  normalizeScriptVersion,
  resolveScriptVersion,
} from './scriptVersioning'
import { isSampleMatch } from './sampleMatch'

export type StatsTimeRange = 'all' | '30d' | '90d' | 'year'
export type StatsOutcomeKind = MatchOutcomeKind | 'ongoing'

export interface StatsOutcomeInfo {
  kind: StatsOutcomeKind
  label: string
  customLabel?: string
}

export interface MatchStatsFilter {
  scriptName?: string
  scriptVersion?: string
  timeRange: StatsTimeRange
  minGames: number
  nowMs?: number
}

export interface AvailableScriptVersionOption {
  key: string
  label: string
  games: number
}

export interface TrendPoint {
  matchId: string
  title: string
  scriptName: string
  scriptVersion?: string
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
  scriptVersion?: string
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
  groupKey: string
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

export interface ScriptVersionStatRow {
  versionKey: string
  versionLabel?: string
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
  versions: ScriptVersionStatRow[]
}

export interface RoleVersionStatRow {
  versionKey: string
  label: string
  isOfficial: boolean
  roleId: string
  role: RoleDef
  sourceScripts: string[]
  games: number
  decidedGames: number
  wins: number
  losses: number
  winRate: number | null
  survivalCount: number
  survivalRate: number
  topPlayers: { displayName: string; count: number }[]
}

export interface RoleStatRow {
  groupKey: string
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
  versions: RoleVersionStatRow[]
}

export interface AwardMatchRef {
  matchId: string
  title: string
  scriptName: string
  scriptVersion?: string
  playedAt: string
  dateLabel: string
  recipientNames: string[]
}

export interface AwardPlayerRankRow {
  playerKey: string
  displayName: string
  count: number
  games: number
  awardRate: number | null
}

export interface AwardStatRow {
  awardId: string
  name: string
  tone: AwardToneId
  description?: string
  archived: boolean
  totalCount: number
  matchCount: number
  topRecipients: AwardPlayerRankRow[]
  recentMatches: AwardMatchRef[]
}

export interface PlayerAwardCountItem {
  awardId: string
  name: string
  tone: AwardToneId
  archived: boolean
  count: number
}

export interface PlayerAwardSummaryRow {
  playerKey: string
  displayName: string
  games: number
  totalAwards: number
  awardRate: number | null
  awards: PlayerAwardCountItem[]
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
  availableScriptVersions: AvailableScriptVersionOption[]
  allObservedPlayerNames: string[]
  trend: TrendPoint[]
  recentMatches: TrendPoint[]
  players: PlayerStatRow[]
  scripts: ScriptStatRow[]
  roles: RoleStatRow[]
  awards: AwardStatRow[]
  playerAwards: PlayerAwardSummaryRow[]
  totalAwardGrants: number
}

interface EffectiveAlignmentInfo {
  kind: 'good' | 'evil' | 'custom' | 'unknown'
  label: string
}

interface PlayerRoleAccumulator {
  groupKey: string
  role: RoleDef
  isOfficial: boolean
  lastPlayedMs: number
  games: number
  decidedGames: number
  wins: number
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
  roles: Map<string, PlayerRoleAccumulator>
  history: { sortMs: number; item: PlayerMatchHistoryItem }[]
}

interface ScriptVersionAccumulator {
  versionKey: string
  versionLabel?: string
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
  versions: Map<string, ScriptVersionAccumulator>
}

interface RoleScriptSourceAccumulator {
  scriptName: string
  scriptVersion?: string
  count: number
  latestMs: number
}

interface RoleVersionAccumulator {
  versionKey: string
  isOfficial: boolean
  role: RoleDef
  games: number
  decidedGames: number
  wins: number
  losses: number
  survivalCount: number
  lastPlayedMs: number
  playerCounts: Map<string, { displayName: string; count: number }>
  scriptSources: Map<string, RoleScriptSourceAccumulator>
}

interface RoleAccumulator {
  groupKey: string
  role: RoleDef
  games: number
  decidedGames: number
  wins: number
  losses: number
  survivalCount: number
  playerCounts: Map<string, { displayName: string; count: number }>
  versions: Map<string, RoleVersionAccumulator>
}

interface StatsRoleIdentity {
  groupKey: string
  versionKey: string
  isOfficial: boolean
  role: RoleDef
}

const DAY_MS = 86_400_000
const MATCH_STATS_EXTRACT_CACHE_MAX = 500

interface ExtractedMatchSeatRow {
  seatId: string
  seatName: string
  initialRole?: RoleDef
  initialStatsRole?: StatsRoleIdentity
  finalRole?: RoleDef
  alignment: EffectiveAlignmentInfo
  survived: boolean
}

interface ExtractedMatchStatsData {
  outcome: StatsOutcomeInfo
  scriptName: string
  title: string
  nightCount: number
  dayCount: number
  playerCount: number
  seats: ExtractedMatchSeatRow[]
}

interface CachedMatchStatsEntry {
  match: Match
  signature: string
  data: ExtractedMatchStatsData
}

const matchStatsExtractCache = new Map<string, CachedMatchStatsEntry>()

function buildMatchStatsSignature(match: Match): string {
  const firstEv = match.events[0]
  const lastEv = match.events[match.events.length - 1]
  const playersSig = match.players
    .map(
      (p) =>
        `${p.id}:${p.name}:${p.roleId ?? ''}:${p.cognitiveOverrideRoleId ?? ''}`,
    )
    .join('|')
  const outcomeSig = match.outcome
    ? `${match.outcome.winner ?? ''}:${match.outcome.note ?? ''}`
    : ''
  const metaOverrides = match.meta?.playerStatusOverrides
    ? JSON.stringify(match.meta.playerStatusOverrides)
    : ''
  return [
    match.title ?? '',
    match.script.id,
    match.script.name,
    String(match.script.roles.length),
    String(match.phases.length),
    String(match.events.length),
    firstEv ? `${firstEv.id}:${(firstEv.text ?? '').length}` : '',
    lastEv ? `${lastEv.id}:${(lastEv.text ?? '').length}` : '',
    outcomeSig,
    playersSig,
    metaOverrides,
  ].join('\u001f')
}

function extractMatchStatsData(
  match: Match,
  lng: AppLocale,
): ExtractedMatchStatsData {
  const cacheKey = `${match.id}::${match.updatedAt}::${lng}`
  const existing = matchStatsExtractCache.get(cacheKey)
  if (existing) {
    if (existing.match === match) {
      matchStatsExtractCache.delete(cacheKey)
      matchStatsExtractCache.set(cacheKey, existing)
      return existing.data
    }
    const sig = buildMatchStatsSignature(match)
    if (existing.signature === sig) {
      existing.match = match
      matchStatsExtractCache.delete(cacheKey)
      matchStatsExtractCache.set(cacheKey, existing)
      return existing.data
    }
  }

  const outcome = resolveStatsOutcome(match, lng)
  const scriptName =
    localizeScriptName(match.script, lng).trim() ||
    (lng === 'en' ? 'Unnamed Script' : '未命名剧本')
  const title = match.title?.trim() || scriptName
  let nightCount = 0
  let dayCount = 0
  for (const phase of match.phases) {
    if (phase.kind === 'night') nightCount += 1
    else if (phase.kind === 'day') dayCount += 1
  }
  const playerCount = match.players.length

  const timeline = derivePlayerTimeline(match)
  const statusSync = deriveLivePlayerStatuses(match, timeline)
  const localizedRoles = localizeScriptRoles(match.script.roles, lng)
  const rawRoleById = new Map(match.script.roles.map((r) => [r.id, r]))
  const roleById = new Map(localizedRoles.map((r) => [r.id, r]))
  const initialById = new Map(timeline.initialPlayers.map((p) => [p.id, p]))
  const latestById = new Map(timeline.latestPlayers.map((p) => [p.id, p]))

  const seats: ExtractedMatchSeatRow[] = match.players.map((seat) => {
    const initialPlayer = initialById.get(seat.id) ?? seat
    const latestPlayer = latestById.get(seat.id) ?? seat
    const initialRole = resolveSeatRoles(initialPlayer, roleById, lng).trueRole
    const initialStatsRole = initialRole
      ? resolveStatsRoleIdentity(
          rawRoleById.get(initialRole.id) ?? initialRole,
          initialRole,
        )
      : undefined
    const finalRole = resolveSeatRoles(latestPlayer, roleById, lng).trueRole
    const alignment = resolveEffectiveAlignment(latestPlayer, roleById, lng)
    const survived = !(statusSync.byPlayerId.get(seat.id)?.dead ?? false)
    return {
      seatId: seat.id,
      seatName: seat.name,
      initialRole,
      initialStatsRole,
      finalRole,
      alignment,
      survived,
    }
  })

  const data: ExtractedMatchStatsData = {
    outcome,
    scriptName,
    title,
    nightCount,
    dayCount,
    playerCount,
    seats,
  }

  if (matchStatsExtractCache.size >= MATCH_STATS_EXTRACT_CACHE_MAX) {
    const oldestKey = matchStatsExtractCache.keys().next().value
    if (oldestKey !== undefined) {
      matchStatsExtractCache.delete(oldestKey)
    }
  }
  matchStatsExtractCache.set(cacheKey, {
    match,
    signature: buildMatchStatsSignature(match),
    data,
  })
  return data
}

/** Clear the per-match stats extraction cache (primarily for tests or memory release). */
export function clearMatchStatsCache(): void {
  matchStatsExtractCache.clear()
}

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
    versions: new Map(),
  }
  map.set(scriptName, created)
  return created
}

function getOrCreateScriptVersionAcc(
  acc: ScriptAccumulator,
  versionKey: string,
  versionLabel: string | undefined,
): ScriptVersionAccumulator {
  const existing = acc.versions.get(versionKey)
  if (existing) {
    if (!existing.versionLabel && versionLabel) {
      existing.versionLabel = versionLabel
    }
    return existing
  }
  const created: ScriptVersionAccumulator = {
    versionKey,
    ...(versionLabel ? { versionLabel } : {}),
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
  acc.versions.set(versionKey, created)
  return created
}

function normalizeAbilityKey(ability?: string): string {
  return (ability ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[。．.]+$/g, '')
    .trim()
}

function cleanRoleKeyForStats(id: string): string {
  return id.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function fnv1a32Stats(input: string, seed: number): number {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function hashVersionText(input: string): string {
  const hi = fnv1a32Stats(input, 0x811c9dc5).toString(16).padStart(8, '0')
  const lo = fnv1a32Stats(`rv1:${input}`, 0x9e3779b1).toString(16).padStart(8, '0')
  return `${hi}${lo}`
}

function buildRoleGroupKey(role: Pick<RoleDef, 'name' | 'faction'>): string {
  return `${normalizeNameKey(role.name)}::${role.faction}`
}

function resolveStatsRoleIdentity(
  rawRole: RoleDef,
  localizedRole: RoleDef,
): StatsRoleIdentity {
  const rawAbilityNorm = normalizeAbilityKey(rawRole.ability)
  const officialZhNorm = normalizeAbilityKey(
    getOfficialRoleChineseMeta(rawRole.id)?.ability,
  )
  const officialEnNorm = normalizeAbilityKey(
    getOfficialRoleEnglishOverlay(rawRole.id)?.ability,
  )
  const isOfficial =
    rawRole.source === 'official' ||
    (isOfficialRoleUnmodifiedName(rawRole) &&
      (!rawAbilityNorm ||
        rawAbilityNorm === officialZhNorm ||
        rawAbilityNorm === officialEnNorm))

  const role: RoleDef = isOfficial
    ? localizedRole
    : {
        ...localizedRole,
        ability: rawRole.ability ?? localizedRole.ability,
        imageUrl: rawRole.imageUrl ?? localizedRole.imageUrl,
        source: rawRole.source,
      }
  const versionKey = isOfficial
    ? 'official'
    : rawAbilityNorm
      ? `custom:${hashVersionText(rawAbilityNorm)}`
      : `custom-id:${cleanRoleKeyForStats(rawRole.id) || 'unnamed'}`

  return {
    groupKey: buildRoleGroupKey(role),
    versionKey,
    isOfficial,
    role,
  }
}

function getOrCreateRoleAcc(
  map: Map<string, RoleAccumulator>,
  identity: StatsRoleIdentity,
): RoleAccumulator {
  const existing = map.get(identity.groupKey)
  if (existing) {
    return existing
  }
  const created: RoleAccumulator = {
    groupKey: identity.groupKey,
    role: identity.role,
    games: 0,
    decidedGames: 0,
    wins: 0,
    losses: 0,
    survivalCount: 0,
    playerCounts: new Map(),
    versions: new Map(),
  }
  map.set(identity.groupKey, created)
  return created
}

function getOrCreateRoleVersionAcc(
  roleAcc: RoleAccumulator,
  identity: StatsRoleIdentity,
): RoleVersionAccumulator {
  const existing = roleAcc.versions.get(identity.versionKey)
  if (existing) {
    return existing
  }
  const created: RoleVersionAccumulator = {
    versionKey: identity.versionKey,
    isOfficial: identity.isOfficial,
    role: identity.role,
    games: 0,
    decidedGames: 0,
    wins: 0,
    losses: 0,
    survivalCount: 0,
    lastPlayedMs: -1,
    playerCounts: new Map(),
    scriptSources: new Map(),
  }
  roleAcc.versions.set(identity.versionKey, created)
  return created
}

function recordRoleParticipation(params: {
  roleAccMap: Map<string, RoleAccumulator>
  playerAcc: PlayerAccumulator
  identity: StatsRoleIdentity
  result: 'win' | 'loss' | 'draw' | 'ongoing'
  survived: boolean
  playedMs: number
  scriptName: string
  scriptVersion?: string
}): void {
  const {
    roleAccMap,
    playerAcc,
    identity,
    result,
    survived,
    playedMs,
    scriptName,
    scriptVersion,
  } = params

  const prevPRole = playerAcc.roles.get(identity.groupKey)
  if (prevPRole) {
    const shouldPromote =
      (identity.isOfficial && !prevPRole.isOfficial) ||
      (identity.isOfficial === prevPRole.isOfficial &&
        playedMs >= prevPRole.lastPlayedMs)
    if (shouldPromote) {
      prevPRole.role = identity.role
      prevPRole.isOfficial = identity.isOfficial
      prevPRole.lastPlayedMs = playedMs
    }
    prevPRole.games += 1
    if (result === 'win' || result === 'loss') {
      prevPRole.decidedGames += 1
      if (result === 'win') prevPRole.wins += 1
    }
  } else {
    playerAcc.roles.set(identity.groupKey, {
      groupKey: identity.groupKey,
      role: identity.role,
      isOfficial: identity.isOfficial,
      lastPlayedMs: playedMs,
      games: 1,
      decidedGames: result === 'win' || result === 'loss' ? 1 : 0,
      wins: result === 'win' ? 1 : 0,
    })
  }

  const roleAcc = getOrCreateRoleAcc(roleAccMap, identity)
  const verAcc = getOrCreateRoleVersionAcc(roleAcc, identity)
  if (playedMs >= verAcc.lastPlayedMs) {
    verAcc.role = identity.role
    verAcc.lastPlayedMs = playedMs
  }
  for (const target of [roleAcc, verAcc]) {
    target.games += 1
    if (survived) target.survivalCount += 1
    if (result === 'win') {
      target.decidedGames += 1
      target.wins += 1
    } else if (result === 'loss') {
      target.decidedGames += 1
      target.losses += 1
    }
    const holder = target.playerCounts.get(playerAcc.key) ?? {
      displayName: playerAcc.displayName,
      count: 0,
    }
    holder.displayName = playerAcc.displayName
    holder.count += 1
    target.playerCounts.set(playerAcc.key, holder)
  }

  const srcKey = `${scriptName}::${scriptVersion ?? ''}`
  const prevSrc = verAcc.scriptSources.get(srcKey)
  if (prevSrc) {
    prevSrc.count += 1
    if (playedMs > prevSrc.latestMs) prevSrc.latestMs = playedMs
  } else {
    verAcc.scriptSources.set(srcKey, {
      scriptName,
      ...(scriptVersion ? { scriptVersion } : {}),
      count: 1,
      latestMs: playedMs,
    })
  }
}

function recordPlayerMatchParticipation(params: {
  match: Match
  outcome: StatsOutcomeInfo
  playedAt: string
  playedMs: number
  title: string
  scriptName: string
  scriptVersion?: string
  playerAcc: PlayerAccumulator
  roleAccMap: Map<string, RoleAccumulator>
  initialStatsRole: StatsRoleIdentity | undefined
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
    scriptVersion,
    playerAcc,
    roleAccMap,
    initialStatsRole,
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

  if (initialStatsRole) {
    recordRoleParticipation({
      roleAccMap,
      playerAcc,
      identity: initialStatsRole,
      result,
      survived,
      playedMs,
      scriptName,
      scriptVersion,
    })
  }

  playerAcc.history.push({
    sortMs: playedMs,
    item: {
      matchId: match.id,
      title,
      scriptName,
      ...(scriptVersion ? { scriptVersion } : {}),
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
    const allRoles: PlayerRoleBreakdown[] = [...acc.roles.values()]
      .map((r) => ({
        groupKey: r.groupKey,
        roleId: r.role.id,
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
      const versions: ScriptVersionStatRow[] = [...acc.versions.values()]
        .map((v) => {
          const vBinary = v.goodWins + v.evilWins
          return {
            versionKey: v.versionKey,
            ...(v.versionLabel ? { versionLabel: v.versionLabel } : {}),
            games: v.games,
            finishedGames: v.finishedGames,
            goodWins: v.goodWins,
            evilWins: v.evilWins,
            draws: v.draws,
            customWins: v.customWins,
            ongoing: v.ongoing,
            goodWinRate: computeRate(v.goodWins, vBinary),
            evilWinRate: computeRate(v.evilWins, vBinary),
            avgPlayers: v.games > 0 ? v.totalPlayers / v.games : 0,
            avgNights: v.games > 0 ? v.totalNights / v.games : 0,
            avgDays: v.games > 0 ? v.totalDays / v.games : 0,
            lastPlayedAt: v.lastPlayedAt,
          }
        })
        .sort((a, b) => {
          const msA = Date.parse(a.lastPlayedAt) || 0
          const msB = Date.parse(b.lastPlayedAt) || 0
          return msB - msA || b.games - a.games
        })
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
        versions,
      }
    })
    .sort(
      (a, b) =>
        b.games - a.games ||
        a.scriptName.localeCompare(b.scriptName, 'zh-Hans-CN'),
    )
}

function buildTopPlayers(
  playerCounts: ReadonlyMap<string, { displayName: string; count: number }>,
): { displayName: string; count: number }[] {
  return [...playerCounts.values()]
    .sort(
      (a, b) =>
        b.count - a.count ||
        a.displayName.localeCompare(b.displayName, 'zh-Hans-CN'),
    )
    .slice(0, 2)
}

function finalizeRoleVersionLabel(
  ver: RoleVersionAccumulator,
  customScriptNameUsage: ReadonlyMap<string, number>,
  lng: AppLocale,
): { label: string; sourceScripts: string[] } {
  const sortedSources = [...ver.scriptSources.values()].sort(
    (a, b) => b.count - a.count || b.latestMs - a.latestMs,
  )
  const sourceScripts: string[] = []
  const seenSource = new Set<string>()
  const distinctScriptNames: string[] = []
  const seenName = new Set<string>()
  for (const src of sortedSources) {
    const formatted = formatScriptNameWithVersion(src.scriptName, src.scriptVersion)
    if (!seenSource.has(formatted)) {
      seenSource.add(formatted)
      sourceScripts.push(formatted)
    }
    if (!seenName.has(src.scriptName)) {
      seenName.add(src.scriptName)
      distinctScriptNames.push(src.scriptName)
    }
  }
  if (ver.isOfficial) {
    return {
      label: tStatic('stats:roles.officialVersion', undefined, lng),
      sourceScripts,
    }
  }
  const primary = sortedSources[0]
  if (!primary) {
    return { label: ver.role.id, sourceScripts }
  }
  if (distinctScriptNames.length > 1) {
    return {
      label: tStatic(
        'stats:roles.multiScriptSource',
        {
          name: distinctScriptNames[0],
          count: distinctScriptNames.length,
          more: distinctScriptNames.length - 1,
        },
        lng,
      ),
      sourceScripts,
    }
  }
  const nameSharedByMultipleCustom =
    (customScriptNameUsage.get(primary.scriptName) ?? 0) > 1
  const label =
    nameSharedByMultipleCustom || primary.scriptVersion
      ? formatScriptNameWithVersion(primary.scriptName, primary.scriptVersion)
      : primary.scriptName
  return { label, sourceScripts }
}

function finalizeRoleVersions(
  versionsMap: ReadonlyMap<string, RoleVersionAccumulator>,
  lng: AppLocale,
): RoleVersionStatRow[] {
  const customScriptNameUsage = new Map<string, number>()
  for (const ver of versionsMap.values()) {
    if (ver.isOfficial) continue
    const names = new Set<string>()
    for (const src of ver.scriptSources.values()) names.add(src.scriptName)
    for (const name of names) {
      customScriptNameUsage.set(name, (customScriptNameUsage.get(name) ?? 0) + 1)
    }
  }

  const rawRows = [...versionsMap.values()]
    .map((ver) => {
      const { label, sourceScripts } = finalizeRoleVersionLabel(
        ver,
        customScriptNameUsage,
        lng,
      )
      return {
        versionKey: ver.versionKey,
        label,
        isOfficial: ver.isOfficial,
        roleId: ver.role.id,
        role: ver.role,
        sourceScripts,
        games: ver.games,
        decidedGames: ver.decidedGames,
        wins: ver.wins,
        losses: ver.losses,
        winRate: computeRate(ver.wins, ver.decidedGames),
        survivalCount: ver.survivalCount,
        survivalRate: ver.games > 0 ? ver.survivalCount / ver.games : 0,
        topPlayers: buildTopPlayers(ver.playerCounts),
        lastPlayedMs: ver.lastPlayedMs,
      }
    })
    .sort(
      (a, b) =>
        Number(b.isOfficial) - Number(a.isOfficial) ||
        b.games - a.games ||
        b.lastPlayedMs - a.lastPlayedMs ||
        a.label.localeCompare(b.label, 'zh-Hans-CN'),
    )

  const labelCounts = new Map<string, number>()
  for (const row of rawRows) {
    labelCounts.set(row.label, (labelCounts.get(row.label) ?? 0) + 1)
  }
  const labelCursor = new Map<string, number>()
  return rawRows.map(({ lastPlayedMs: _unused, ...row }) => {
    const total = labelCounts.get(row.label) ?? 1
    if (total <= 1) return row
    const idx = (labelCursor.get(row.label) ?? 0) + 1
    labelCursor.set(row.label, idx)
    return { ...row, label: `${row.label} (#${idx})` }
  })
}

function finalizeRoles(
  map: Map<string, RoleAccumulator>,
  minGames: number,
  lng: AppLocale,
): RoleStatRow[] {
  const rows: RoleStatRow[] = []
  for (const acc of map.values()) {
    if (acc.games < minGames) continue
    const versions = finalizeRoleVersions(acc.versions, lng)
    const repRole = versions[0]?.role ?? acc.role

    rows.push({
      groupKey: acc.groupKey,
      roleId: repRole.id,
      role: repRole,
      games: acc.games,
      decidedGames: acc.decidedGames,
      wins: acc.wins,
      losses: acc.losses,
      winRate: computeRate(acc.wins, acc.decidedGames),
      survivalCount: acc.survivalCount,
      survivalRate: acc.games > 0 ? acc.survivalCount / acc.games : 0,
      topPlayers: buildTopPlayers(acc.playerCounts),
      versions,
    })
  }
  return rows.sort(
    (a, b) =>
      b.games - a.games ||
      (b.winRate ?? -1) - (a.winRate ?? -1) ||
      a.role.name.localeCompare(b.role.name, 'zh-Hans-CN'),
  )
}

interface ResolvedMatchVersion {
  versionKey: string
  versionLabel?: string
}

function formatYearMonthPeriod(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return 'legacy'
  const d = new Date(ms)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  return `${d.getFullYear()}-${month}`
}

function resolveSavedLibraryVersionForMatch(
  match: Match,
  fingerprint: string,
  savedScripts?: readonly SavedCustomScript[],
): string | undefined {
  if (!savedScripts || savedScripts.length === 0) return undefined
  const savedId =
    typeof match.script.meta?.savedScriptId === 'string'
      ? match.script.meta.savedScriptId
      : undefined
  if (savedId) {
    const byId = savedScripts.find((s) => s.id === savedId)
    const ver = byId
      ? normalizeScriptVersion(byId.version ?? byId.snapshot.version)
      : undefined
    if (ver) return ver
  }
  const nameKey = normalizeNameKey(match.script.name)
  const byHash = savedScripts.find(
    (s) =>
      normalizeNameKey(s.name) === nameKey &&
      getSavedScriptContentHash(s) === fingerprint,
  )
  return byHash
    ? normalizeScriptVersion(byHash.version ?? byHash.snapshot.version)
    : undefined
}

function buildMatchVersionInfoMap(
  entries: ReadonlyArray<{ match: Match; ms: number }>,
  lng: AppLocale,
  savedScripts?: readonly SavedCustomScript[],
): Map<string, ResolvedMatchVersion> {
  interface RawInfo {
    matchId: string
    scriptName: string
    ms: number
    fp: string
    explicitVer?: string
  }
  const byScript = new Map<string, RawInfo[]>()
  for (const { match, ms } of entries) {
    const scriptName =
      localizeScriptName(match.script, lng).trim() ||
      (lng === 'en' ? 'Unnamed Script' : '未命名剧本')
    const fp = computeScriptContentFingerprint(match.script)
    const explicitVer =
      resolveScriptVersion(match.script) ??
      resolveSavedLibraryVersionForMatch(match, fp, savedScripts)
    const list = byScript.get(scriptName)
    const info: RawInfo = { matchId: match.id, scriptName, ms, fp, explicitVer }
    if (list) list.push(info)
    else byScript.set(scriptName, [info])
  }

  const out = new Map<string, ResolvedMatchVersion>()
  for (const list of byScript.values()) {
    const fpEarliestMs = new Map<string, number>()
    let hasExplicit = false
    for (const item of list) {
      if (item.explicitVer) hasExplicit = true
      else {
        const prev = fpEarliestMs.get(item.fp)
        if (prev === undefined || item.ms < prev) fpEarliestMs.set(item.fp, item.ms)
      }
    }
    const singleUnversioned = !hasExplicit && fpEarliestMs.size <= 1
    if (singleUnversioned) {
      for (const item of list) out.set(item.matchId, { versionKey: '__default__' })
      continue
    }
    const unversionedFps = [...fpEarliestMs.entries()].sort((a, b) => a[1] - b[1])
    const fpLabels = new Map<string, string>()
    const usedLabels = new Set<string>()
    for (const [fp, minMs] of unversionedFps) {
      const base = formatYearMonthPeriod(minMs)
      let label = base
      let idx = 2
      while (usedLabels.has(label)) {
        label = `${base} (#${idx})`
        idx += 1
      }
      usedLabels.add(label)
      fpLabels.set(fp, label)
    }
    for (const item of list) {
      if (item.explicitVer) {
        out.set(item.matchId, {
          versionKey: item.explicitVer.toLowerCase(),
          versionLabel: item.explicitVer,
        })
      } else {
        out.set(item.matchId, {
          versionKey: `fp:${item.fp}`,
          versionLabel: fpLabels.get(item.fp),
        })
      }
    }
  }
  return out
}

function collectAvailableScriptVersions(
  scriptEntries: ReadonlyArray<{ match: Match; ms: number }>,
  versionMap: ReadonlyMap<string, ResolvedMatchVersion>,
  defaultLabel: string,
): AvailableScriptVersionOption[] {
  const byKey = new Map<
    string,
    { key: string; label: string; games: number; latestMs: number }
  >()
  for (const { match, ms } of scriptEntries) {
    const ver = versionMap.get(match.id)
    if (!ver) continue
    const label = ver.versionLabel ?? defaultLabel
    const prev = byKey.get(ver.versionKey)
    if (prev) {
      prev.games += 1
      if (ms > prev.latestMs) prev.latestMs = ms
    } else {
      byKey.set(ver.versionKey, {
        key: ver.versionKey,
        label,
        games: 1,
        latestMs: ms,
      })
    }
  }
  if (byKey.size < 2) return []
  return [...byKey.values()]
    .sort((a, b) => b.latestMs - a.latestMs || b.games - a.games)
    .map(({ key, label, games }) => ({ key, label, games }))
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
  savedScripts?: readonly SavedCustomScript[],
  customAwards?: readonly CustomAwardDef[],
): MatchStatsSummary {
  const lng = locale ?? getCurrentLocale()
  const nowMs = filter.nowMs ?? Date.now()
  const cutoffMs = resolveTimeCutoff(filter.timeRange, nowMs)
  const eligibleMatches = matches.filter((m) => !isSampleMatch(m))
  const { availableScripts, allObservedPlayerNames } =
    collectCatalogMetadata(eligibleMatches, lng)

  const timeFiltered = eligibleMatches
    .map((match) => ({ match, ...resolveMatchTimestamp(match) }))
    .filter(({ ms }) => cutoffMs === null || ms >= cutoffMs)
  const versionMap = buildMatchVersionInfoMap(timeFiltered, lng, savedScripts)

  const scriptMatched = timeFiltered.filter(({ match }) => {
    if (!filter.scriptName) return true
    const localized = localizeScriptName(match.script, lng)
    return localized === filter.scriptName || match.script.name === filter.scriptName
  })

  const availableScriptVersions = filter.scriptName
    ? collectAvailableScriptVersions(
        scriptMatched,
        versionMap,
        tStatic('stats:scripts.defaultVersion', undefined, lng),
      )
    : []

  const filtered = scriptMatched
    .filter(({ match }) => {
      if (!filter.scriptVersion) return true
      return versionMap.get(match.id)?.versionKey === filter.scriptVersion
    })
    .sort((a, b) => a.ms - b.ms)

  const playerAccMap = new Map<string, PlayerAccumulator>()
  const scriptAccMap = new Map<string, ScriptAccumulator>()
  const roleAccMap = new Map<string, RoleAccumulator>()
  const awardTemplateList = customAwards ?? []
  const awardById = new Map(awardTemplateList.map((a) => [a.id, a]))
  const awardOrderById = new Map(awardTemplateList.map((a, idx) => [a.id, idx]))
  const awardAccMap = new Map<
    string,
    {
      awardId: string
      name: string
      tone: AwardToneId
      description?: string
      archived: boolean
      totalCount: number
      matchIds: Set<string>
      recipients: Map<string, { playerKey: string; count: number }>
      matchRefs: { sortMs: number; ref: AwardMatchRef }[]
    }
  >()
  const playerAwardMap = new Map<
    string,
    Map<
      string,
      {
        awardId: string
        name: string
        tone: AwardToneId
        archived: boolean
        count: number
      }
    >
  >()
  let totalAwardGrants = 0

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
    const extracted = extractMatchStatsData(match, lng)
    const {
      outcome,
      scriptName,
      title,
      nightCount,
      dayCount,
      playerCount,
      seats,
    } = extracted
    const resolvedVer = versionMap.get(match.id) ?? { versionKey: '__default__' }
    const scriptVersion = resolvedVer.versionLabel

    totalPlayers += playerCount
    totalNights += nightCount
    totalDays += dayCount

    const scriptAcc = getOrCreateScriptAcc(scriptAccMap, scriptName)
    const verAcc = getOrCreateScriptVersionAcc(
      scriptAcc,
      resolvedVer.versionKey,
      resolvedVer.versionLabel,
    )
    for (const acc of [scriptAcc, verAcc]) {
      acc.games += 1
      acc.totalPlayers += playerCount
      acc.totalNights += nightCount
      acc.totalDays += dayCount
      if (ms >= acc.lastPlayedMs) {
        acc.lastPlayedMs = ms
        acc.lastPlayedAt = iso
      }
    }

    if (outcome.kind === 'ongoing') {
      ongoingMatches += 1
      scriptAcc.ongoing += 1
      verAcc.ongoing += 1
    } else {
      finishedMatches += 1
      scriptAcc.finishedGames += 1
      verAcc.finishedGames += 1
      if (outcome.kind === 'good') {
        goodWins += 1
        cumGoodWins += 1
        scriptAcc.goodWins += 1
        verAcc.goodWins += 1
      } else if (outcome.kind === 'evil') {
        evilWins += 1
        cumEvilWins += 1
        scriptAcc.evilWins += 1
        verAcc.evilWins += 1
      } else if (outcome.kind === 'draw' || outcome.kind === 'ended') {
        draws += 1
        scriptAcc.draws += 1
        verAcc.draws += 1
      } else {
        customWins += 1
        scriptAcc.customWins += 1
        verAcc.customWins += 1
      }
      finishedIndex += 1
      const cumBinary = cumGoodWins + cumEvilWins
      trend.push({
        matchId: match.id,
        title,
        scriptName,
        ...(scriptVersion ? { scriptVersion } : {}),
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
        ...(scriptVersion ? { scriptVersion } : {}),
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

    for (const seat of seats) {
      const identity = resolveIdentity(seat.seatName, aliasMap, lng)
      const playerAcc = getOrCreatePlayerAcc(
        playerAccMap,
        identity,
        ms,
        aliasMap,
      )

      recordPlayerMatchParticipation({
        match,
        outcome,
        playedAt: iso,
        playedMs: ms,
        title,
        scriptName,
        scriptVersion,
        playerAcc,
        roleAccMap,
        initialStatsRole: seat.initialStatsRole,
        initialRole: seat.initialRole,
        finalRole: seat.finalRole,
        alignment: seat.alignment,
        survived: seat.survived,
      })
    }

    const matchAwards = readMatchPlayerAwards(match)
    if (matchAwards.length > 0) {
      const seatById = new Map(match.players.map((s) => [s.id, s]))
      const recipientsByAwardInMatch = new Map<string, Set<string>>()
      for (const entry of matchAwards) {
        const seat = seatById.get(entry.playerId)
        if (!seat) continue
        const identity = resolveIdentity(seat.name, aliasMap, lng)
        const resolved = resolveMatchAwardDisplay(entry, awardById)
        totalAwardGrants += 1

        let acc = awardAccMap.get(resolved.awardId)
        if (!acc) {
          acc = {
            awardId: resolved.awardId,
            name: resolved.name,
            tone: resolved.tone,
            ...(resolved.description ? { description: resolved.description } : {}),
            archived: resolved.archived,
            totalCount: 0,
            matchIds: new Set<string>(),
            recipients: new Map(),
            matchRefs: [],
          }
          awardAccMap.set(resolved.awardId, acc)
        }
        acc.totalCount += 1
        acc.matchIds.add(match.id)
        const prevRec = acc.recipients.get(identity.key)
        if (prevRec) prevRec.count += 1
        else acc.recipients.set(identity.key, { playerKey: identity.key, count: 1 })

        let recSet = recipientsByAwardInMatch.get(resolved.awardId)
        if (!recSet) {
          recSet = new Set<string>()
          recipientsByAwardInMatch.set(resolved.awardId, recSet)
        }
        recSet.add(playerAccMap.get(identity.key)?.displayName ?? identity.displayName)

        let pMap = playerAwardMap.get(identity.key)
        if (!pMap) {
          pMap = new Map()
          playerAwardMap.set(identity.key, pMap)
        }
        const prevPAward = pMap.get(resolved.awardId)
        if (prevPAward) prevPAward.count += 1
        else {
          pMap.set(resolved.awardId, {
            awardId: resolved.awardId,
            name: resolved.name,
            tone: resolved.tone,
            archived: resolved.archived,
            count: 1,
          })
        }
      }

      for (const [awardId, recSet] of recipientsByAwardInMatch.entries()) {
        const acc = awardAccMap.get(awardId)
        if (!acc) continue
        acc.matchRefs.push({
          sortMs: ms,
          ref: {
            matchId: match.id,
            title,
            scriptName,
            ...(scriptVersion ? { scriptVersion } : {}),
            playedAt: iso,
            dateLabel: formatShortDate(iso, ms),
            recipientNames: [...recSet],
          },
        })
      }
    }
  }

  const binaryTotal = goodWins + evilWins
  const totalMatches = filtered.length
  const minGames = Math.max(1, Math.floor(filter.minGames))
  const players = finalizePlayers(playerAccMap, totalMatches, minGames)
  const scripts = finalizeScripts(scriptAccMap)
  const roles = finalizeRoles(roleAccMap, minGames, lng)
  const recentMatches = recentCandidates
    .sort((a, b) => b.sortMs - a.sortMs)
    .slice(0, 8)
    .map((item) => item.point)

  const awards: AwardStatRow[] = [...awardAccMap.values()]
    .map((acc) => {
      const topRecipients: AwardPlayerRankRow[] = [...acc.recipients.values()]
        .map((rec) => {
          const pAcc = playerAccMap.get(rec.playerKey)
          const games = pAcc?.games ?? rec.count
          return {
            playerKey: rec.playerKey,
            displayName: pAcc?.displayName ?? rec.playerKey,
            count: rec.count,
            games,
            awardRate: computeRate(rec.count, games),
          }
        })
        .sort(
          (a, b) =>
            b.count - a.count ||
            (b.awardRate ?? 0) - (a.awardRate ?? 0) ||
            a.displayName.localeCompare(b.displayName, lng),
        )
      const recentAwardMatches = acc.matchRefs
        .sort((a, b) => b.sortMs - a.sortMs)
        .slice(0, 12)
        .map((m) => m.ref)
      return {
        awardId: acc.awardId,
        name: acc.name,
        tone: acc.tone,
        ...(acc.description ? { description: acc.description } : {}),
        archived: acc.archived,
        totalCount: acc.totalCount,
        matchCount: acc.matchIds.size,
        topRecipients,
        recentMatches: recentAwardMatches,
      }
    })
    .sort((a, b) => {
      if (a.archived !== b.archived) return a.archived ? 1 : -1
      if (b.totalCount !== a.totalCount) return b.totalCount - a.totalCount
      const oa = awardOrderById.get(a.awardId) ?? 9999
      const ob = awardOrderById.get(b.awardId) ?? 9999
      if (oa !== ob) return oa - ob
      return a.name.localeCompare(b.name, lng)
    })

  const playerAwards: PlayerAwardSummaryRow[] = [...playerAwardMap.entries()]
    .map(([playerKey, map]) => {
      const pAcc = playerAccMap.get(playerKey)
      const list = [...map.values()].sort((a, b) => {
        if (a.archived !== b.archived) return a.archived ? 1 : -1
        if (b.count !== a.count) return b.count - a.count
        return a.name.localeCompare(b.name, lng)
      })
      const totalAwards = list.reduce((sum, item) => sum + item.count, 0)
      const games = pAcc?.games ?? totalAwards
      return {
        playerKey,
        displayName: pAcc?.displayName ?? playerKey,
        games,
        totalAwards,
        awardRate: computeRate(totalAwards, games),
        awards: list,
      }
    })
    .sort(
      (a, b) =>
        b.totalAwards - a.totalAwards ||
        (b.awardRate ?? 0) - (a.awardRate ?? 0) ||
        a.displayName.localeCompare(b.displayName, lng),
    )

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
    availableScriptVersions,
    allObservedPlayerNames,
    trend,
    recentMatches,
    players,
    scripts,
    roles,
    awards,
    playerAwards,
    totalAwardGrants,
  }
}
