import {
  readMatchPlayerAwards,
  resolveMatchOutcome,
  type AwardIconId,
  type AwardToneId,
  type FactionId,
  type Match,
  type MatchOutcomeKind,
  type PhaseKind,
  type RoleDef,
} from '@/domain'
import {
  isOfficialEditionId,
  type OfficialEditionId,
} from '@/adapters/script/officialEditionMeta'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  normalizeAwardDescription,
  normalizeAwardIcon,
  normalizeAwardNote,
  normalizeAwardTone,
} from './customAwards'
import { expandLogTextPlain, stripTextColorMarkup } from './customTextCompose'
import { getRoleMentionSearchNames, localizeScriptName } from './roleLocalization'
import { isSampleMatch } from './sampleMatch'
import { resolveScriptVersion } from './scriptVersioning'

export interface MatchSummaryRoleRef {
  id: string
  name: string
  faction: FactionId
  iconKey?: string
  imageUrl?: string
  source?: RoleDef['source']
}

export interface MatchSummarySeatRole {
  playerId: string
  role: MatchSummaryRoleRef
  cognitiveOverrideRole?: MatchSummaryRoleRef
}

export interface MatchSummaryAwardEntry {
  awardId: string
  playerId: string
  playerName: string
  seatNumber: number
  snapshotName: string
  snapshotTone: AwardToneId
  snapshotIcon?: AwardIconId
  snapshotDescription?: string
  note?: string
}

/**
 * Lightweight projection of a `Match` persisted in IndexedDB's `match_summaries`
 * object store so Home cards, drawers, search/filter, and Career KPIs load without
 * deserializing full `events[]`, base64 `images[]`, or full `script.roles[]`.
 */
export interface MatchSummary {
  id: string
  title?: string
  scriptId: string
  scriptName: string
  scriptNameZh: string
  scriptNameEn: string
  scriptVersion?: string
  scriptEditionId?: OfficialEditionId
  scriptLogoUrl?: string
  playerCount: number
  assignedSeatCount: number
  eventCount: number
  hasEvents: boolean
  nightCount: number
  dayCount: number
  currentPhaseKind: PhaseKind
  currentPhaseIndex: number
  currentPhaseLabel?: string
  outcomeKind: MatchOutcomeKind | 'ongoing'
  winner: MatchOutcomeKind | null
  outcomeCustomLabel?: string
  outcomeNote?: string
  isFinished: boolean
  isSample: boolean
  createdAt: string
  updatedAt: string
  latestLogPreview: string | null
  latestLogPreviewEn: string | null
  latestLogIsImageOnly: boolean
  searchText: string
  playerNames: string[]
  seatRolePreviews: MatchSummarySeatRole[]
  awardEntries: MatchSummaryAwardEntry[]
}

export interface HomeCareerSummary {
  totalMatches: number
  finishedMatches: number
  ongoingMatches: number
  goodWins: number
  evilWins: number
  draws: number
  customWins: number
  goodWinRate: number | null
  evilWinRate: number | null
  uniquePlayerCount: number
  uniqueScriptCount: number
}

const MAX_SEAT_ROLE_PREVIEWS = 12
const LATEST_LOG_MAX_CHARS = 108

const STANDARD_PHASE_LABEL_RE =
  /^(?:准备阶段|终局|结束阶段|第\s*\d+\s*[夜天]|Setup|End|Night\s+\d+|Day\s+\d+)$/i

function resolveScriptEditionId(match: Match): OfficialEditionId | undefined {
  if (match.script.origin.kind === 'official-library') {
    if (
      match.script.origin.editionId &&
      isOfficialEditionId(match.script.origin.editionId)
    ) {
      return match.script.origin.editionId
    }
    if (isOfficialEditionId(match.script.id)) {
      return match.script.id
    }
  }
  if (isOfficialEditionId(match.script.id)) {
    return match.script.id
  }
  return undefined
}

function toSummaryRoleRef(role: RoleDef): MatchSummaryRoleRef {
  return {
    id: role.id,
    name: role.name,
    faction: role.faction,
    ...(role.iconKey ? { iconKey: role.iconKey } : {}),
    ...(role.imageUrl ? { imageUrl: role.imageUrl } : {}),
    ...(role.source ? { source: role.source } : {}),
  }
}

function resolveCurrentPhaseSummary(match: Match): {
  kind: PhaseKind
  index: number
  customLabel?: string
} {
  if (match.phases.length === 0) {
    return { kind: 'setup', index: 0 }
  }
  const populatedPhaseIds = new Set(match.events.map((ev) => ev.phaseId))
  let target = match.phases[match.phases.length - 1]!
  for (let i = match.phases.length - 1; i >= 0; i -= 1) {
    const phase = match.phases[i]!
    if (populatedPhaseIds.has(phase.id)) {
      target = phase
      break
    }
  }
  const trimmedLabel = target.label?.trim()
  const customLabel =
    trimmedLabel && !STANDARD_PHASE_LABEL_RE.test(trimmedLabel)
      ? trimmedLabel
      : undefined
  return {
    kind: target.kind,
    index: target.index,
    ...(customLabel ? { customLabel } : {}),
  }
}

function truncatePreview(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`
}

function extractLatestLogSummary(match: Match): {
  zh: string | null
  en: string | null
  imageOnly: boolean
} {
  for (let i = match.events.length - 1; i >= 0; i -= 1) {
    const ev = match.events[i]!
    const rawText = (ev.text ?? '').trim()
    const hasImages = Boolean(ev.images && ev.images.length > 0)
    if (!rawText) {
      if (hasImages) {
        return { zh: null, en: null, imageOnly: true }
      }
      continue
    }
    const ctx = { players: match.players, roles: match.script.roles }
    const zhExpanded = stripTextColorMarkup(
      expandLogTextPlain(rawText, ctx, 'zh-CN'),
    )
      .replace(/\s+/g, ' ')
      .trim()
    if (!zhExpanded) {
      if (hasImages) {
        return { zh: null, en: null, imageOnly: true }
      }
      continue
    }
    const enExpanded = stripTextColorMarkup(
      expandLogTextPlain(rawText, ctx, 'en'),
    )
      .replace(/\s+/g, ' ')
      .trim()
    return {
      zh: truncatePreview(zhExpanded, LATEST_LOG_MAX_CHARS),
      en: truncatePreview(enExpanded || zhExpanded, LATEST_LOG_MAX_CHARS),
      imageOnly: false,
    }
  }
  return { zh: null, en: null, imageOnly: false }
}

function buildSearchText(
  match: Match,
  scriptNameZh: string,
  scriptNameEn: string,
  scriptVersion: string | undefined,
  roleById: ReadonlyMap<string, RoleDef>,
): string {
  const parts: string[] = []
  const push = (val: string | undefined) => {
    const clean = val?.trim().toLowerCase()
    if (clean) parts.push(clean)
  }

  push(match.title)
  push(match.script.name)
  push(scriptNameZh)
  push(scriptNameEn)
  push(scriptVersion)

  const roleSearchCache = new Map<string, string[]>()
  const pushRoleSearchNames = (roleId: string | undefined) => {
    if (!roleId) return
    let names = roleSearchCache.get(roleId)
    if (!names) {
      const role = roleById.get(roleId)
      names = role ? getRoleMentionSearchNames(role) : []
      roleSearchCache.set(roleId, names)
    }
    for (const n of names) push(n)
  }

  for (const player of match.players) {
    push(player.name)
    pushRoleSearchNames(player.roleId)
    pushRoleSearchNames(player.cognitiveOverrideRoleId)
  }

  return Array.from(new Set(parts)).join(' ')
}

/** Build a compact, self-contained `MatchSummary` from a full `Match`. */
export function buildMatchSummary(match: Match): MatchSummary {
  const scriptNameZh = localizeScriptName(match.script, 'zh-CN')
  const scriptNameEn = localizeScriptName(match.script, 'en')
  const scriptVersion = resolveScriptVersion(match.script)
  const scriptEditionId = resolveScriptEditionId(match)
  const rawLogo =
    match.script.logoUrl?.trim() ||
    (typeof match.script.meta?.logo === 'string'
      ? match.script.meta.logo.trim()
      : '')

  const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
  const seatRolePreviews: MatchSummarySeatRole[] = []
  let assignedSeatCount = 0
  const playerNames: string[] = []
  const playerById = new Map(match.players.map((p) => [p.id, p]))

  for (const player of match.players) {
    playerNames.push(player.name.trim())
    if (!player.roleId) continue
    const role = roleById.get(player.roleId)
    if (!role) continue
    assignedSeatCount += 1
    if (seatRolePreviews.length < MAX_SEAT_ROLE_PREVIEWS) {
      const overrideRole = player.cognitiveOverrideRoleId
        ? roleById.get(player.cognitiveOverrideRoleId)
        : undefined
      seatRolePreviews.push({
        playerId: player.id,
        role: toSummaryRoleRef(role),
        ...(overrideRole
          ? { cognitiveOverrideRole: toSummaryRoleRef(overrideRole) }
          : {}),
      })
    }
  }

  const rawAwards = readMatchPlayerAwards(match)
  const awardEntries: MatchSummaryAwardEntry[] = []
  for (const entry of rawAwards) {
    const player = playerById.get(entry.playerId)
    if (!player) continue
    const desc = normalizeAwardDescription(entry.snapshotDescription)
    const note = normalizeAwardNote(entry.note)
    awardEntries.push({
      awardId: entry.awardId,
      playerId: player.id,
      playerName: player.name,
      seatNumber: player.seatIndex + 1,
      snapshotName: entry.snapshotName,
      snapshotTone: normalizeAwardTone(entry.snapshotTone),
      snapshotIcon: normalizeAwardIcon(entry.snapshotIcon),
      ...(desc ? { snapshotDescription: desc } : {}),
      ...(note ? { note } : {}),
    })
  }

  const outcome = resolveMatchOutcome(match)
  const outcomeKind: MatchOutcomeKind | 'ongoing' = outcome?.kind ?? 'ongoing'
  const phaseSummary = resolveCurrentPhaseSummary(match)
  const latestLog = extractLatestLogSummary(match)

  let nightCount = 0
  let dayCount = 0
  for (const phase of match.phases) {
    if (phase.kind === 'night') nightCount += 1
    else if (phase.kind === 'day') dayCount += 1
  }

  return {
    id: match.id,
    ...(match.title ? { title: match.title } : {}),
    scriptId: match.script.id,
    scriptName: match.script.name,
    scriptNameZh,
    scriptNameEn,
    ...(scriptVersion ? { scriptVersion } : {}),
    ...(scriptEditionId ? { scriptEditionId } : {}),
    ...(rawLogo ? { scriptLogoUrl: rawLogo } : {}),
    playerCount: match.players.length,
    assignedSeatCount,
    eventCount: match.events.length,
    hasEvents: match.events.length > 0,
    nightCount,
    dayCount,
    currentPhaseKind: phaseSummary.kind,
    currentPhaseIndex: phaseSummary.index,
    ...(phaseSummary.customLabel
      ? { currentPhaseLabel: phaseSummary.customLabel }
      : {}),
    outcomeKind,
    winner: outcome?.kind ?? null,
    ...(outcome?.customLabel ? { outcomeCustomLabel: outcome.customLabel } : {}),
    ...(outcome?.note ? { outcomeNote: outcome.note } : {}),
    isFinished: outcome !== null,
    isSample: isSampleMatch(match),
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
    latestLogPreview: latestLog.zh,
    latestLogPreviewEn: latestLog.en,
    latestLogIsImageOnly: latestLog.imageOnly,
    searchText: buildSearchText(
      match,
      scriptNameZh,
      scriptNameEn,
      scriptVersion,
      roleById,
    ),
    playerNames,
    seatRolePreviews,
    awardEntries,
  }
}

function normalizePlayerKey(
  rawName: string,
  aliasMap: Readonly<Record<string, string>> | undefined,
  locale: AppLocale,
): string {
  const trimmed =
    rawName.trim() || (locale === 'en' ? 'Unnamed Player' : '未命名玩家')
  let key = trimmed.toLowerCase()
  if (!aliasMap) return key
  const visited = new Set<string>([key])
  while (true) {
    const mapped = aliasMap[key]?.trim()
    if (!mapped) break
    const nextKey = mapped.toLowerCase()
    if (!nextKey || visited.has(nextKey)) break
    visited.add(nextKey)
    key = nextKey
  }
  return key
}

/**
 * Compute Home sidebar Career KPI metrics directly from `MatchSummary[]`
 * without deserializing full match records or running full timeline derivation.
 * Excludes guided demo matches (`isSample: true`) identically to `computeMatchStats`.
 */
export function computeHomeCareerSummary(
  summaries: readonly MatchSummary[],
  aliasMap?: Readonly<Record<string, string>>,
  locale?: AppLocale,
): HomeCareerSummary {
  const lng = locale ?? getCurrentLocale()
  let totalMatches = 0
  let finishedMatches = 0
  let ongoingMatches = 0
  let goodWins = 0
  let evilWins = 0
  let draws = 0
  let customWins = 0
  const uniquePlayers = new Set<string>()
  const uniqueScripts = new Set<string>()

  for (const summary of summaries) {
    if (summary.isSample) continue
    totalMatches += 1

    const scriptLabel = (
      lng === 'en' ? summary.scriptNameEn : summary.scriptNameZh
    ).trim() || summary.scriptName.trim() || (lng === 'en' ? 'Unnamed Script' : '未命名剧本')
    uniqueScripts.add(scriptLabel)

    for (const rawName of summary.playerNames) {
      uniquePlayers.add(normalizePlayerKey(rawName, aliasMap, lng))
    }

    switch (summary.outcomeKind) {
      case 'ongoing':
        ongoingMatches += 1
        break
      case 'good':
        finishedMatches += 1
        goodWins += 1
        break
      case 'evil':
        finishedMatches += 1
        evilWins += 1
        break
      case 'draw':
      case 'ended':
        finishedMatches += 1
        draws += 1
        break
      case 'custom':
        finishedMatches += 1
        customWins += 1
        break
    }
  }

  const binaryTotal = goodWins + evilWins
  return {
    totalMatches,
    finishedMatches,
    ongoingMatches,
    goodWins,
    evilWins,
    draws,
    customWins,
    goodWinRate: binaryTotal > 0 ? goodWins / binaryTotal : null,
    evilWinRate: binaryTotal > 0 ? evilWins / binaryTotal : null,
    uniquePlayerCount: uniquePlayers.size,
    uniqueScriptCount: uniqueScripts.size,
  }
}
