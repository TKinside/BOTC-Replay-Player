import crypto from 'node:crypto'
import {
  cleanRoleKey,
  resolveOfficialEdition,
  resolveOfficialRole,
} from './officialCatalog.ts'

export type EffectiveWinner = 'good' | 'evil' | 'draw' | 'custom' | 'ended' | 'ongoing'
export type PlayerBucket = 'lt5' | '5-6' | '7-9' | '10-12' | '13+'

export interface ExtractedRoleFact {
  roleKey: string
  roleNameZh: string
  roleNameEn: string
  roleFaction: string
  isOfficialRole: boolean
  finalAlignment: 'good' | 'evil' | 'custom' | 'unknown'
  won: 1 | 0 | null
  survived: 1 | 0
}

export interface ExtractedMatchFacts {
  playedAt: string
  playedMonth: string
  playerCount: number
  playerBucket: PlayerBucket
  assignedRoleCount: number
  effectiveWinner: EffectiveWinner
  scriptKey: string
  scriptNameZh: string
  scriptNameEn: string
  scriptOrigin: 'official' | 'custom'
  scriptFingerprint: string
  scriptVersion: string | null
  isOfficialScript: boolean
  isEligible: boolean
  dedupeSignature: string
  roles: ExtractedRoleFact[]
}

interface RawRoleDef {
  id: string
  name: string
  faction?: string
  ability?: string
  source?: string
}

interface RawPlayer {
  id: string
  name?: string
  roleId?: string
  cognitiveOverrideRoleId?: string
}

interface RawPhase {
  id: string
  kind?: string
  index?: number
}

interface RawStatusPatch {
  playerId?: string
  statusId?: string
  op?: string
}

interface RawEvent {
  id: string
  typeId?: string
  phaseId?: string
  actorPlayerIds?: string[]
  targetPlayerIds?: string[]
  text?: string
  statusApply?: RawStatusPatch[]
}

interface RawMatch {
  createdAt?: string
  updatedAt?: string
  players?: RawPlayer[]
  phases?: RawPhase[]
  events?: RawEvent[]
  outcome?: { winner?: string; note?: string }
  meta?: Record<string, unknown>
}

interface RawScript {
  id?: string
  name?: string
  version?: string
  origin?: { kind?: string; editionId?: string }
  roles?: RawRoleDef[]
  meta?: Record<string, unknown>
}

const COLOR_TAG_RE = /\[#[0-9a-fA-F]{6}\|([^\]]+)\]/g
const HYPOTHETICAL_PREFIX_RE =
  /^(?:如果|若|倘若|假如|假设|只要|否则|除非|当.+时|if\b|unless\b|suppose\b|assuming\b|otherwise\b|whenever\b)/iu
const NEGATION_BEFORE_SUBJECT_RE =
  /(?:不是|并非|而非|阻止|防止|未能让|无法让|没有让|不会让|不可能让|避免)\s*$|(?:\b(?:not|neither|nor|instead of|rather than|prevent(?:ed|ing)?|stop(?:ped|ping)?|cannot|can't|won't|wouldn't|didn't|did not|does not)\b)\s*$/iu
const DRAW_RE =
  /(?:^|[，,：:\s])(?:(?:说书人)?宣布[：:\s]*)?(?:游戏结束[，,：:\s]*)?(?:本局|游戏|双方)?(?:游戏)?平局(?:$|[，,。！!\s])|\b(?:the\s+)?(?:game|match)\s+(?:ends?\s+in\s+(?:a\s+)?)?draw\b|\ba\s+draw\b|^\s*(?:announced?:?\s*)?draw\s*[.。!]?\s*$/iu
const DRAW_NEGATION_RE =
  /(?:并非|不是|非|没有|未能|无法|不再)平局|\b(?:not|no|never|neither)\s+(?:a\s+)?draw\b/iu
const TERMINATED_RE =
  /(?:^|[，,：:\s])(?:(?:说书人)?宣布[：:\s]*)?(?:游戏|本局)(?:提前)?终止(?:$|[，,。！!\s])|\b(?:game|match)\s+(?:was\s+|is\s+)?(?:terminated|aborted|cancelled|canceled)\b/iu
const GOOD_WIN_RE =
  /(善良阵营|善良方|好人阵营|好人方|善良|好人)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出|胜(?=$|[，,。！!\s]))|\b(good(?:\s+team)?|town)\s+(?:wins?|won|is\s+victorious|victorious)\b/iu
const EVIL_WIN_RE =
  /(邪恶阵营|邪恶方|坏人阵营|坏人方|邪恶|坏人)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出|胜(?=$|[，,。！!\s]))|\b(evil(?:\s+team)?)\s+(?:wins?|won|is\s+victorious|victorious)\b/iu
const BARE_GAME_END_RE =
  /^(?:(?:说书人)?宣布[：:\s]*)?(?:游戏结束|本局结束|对局结束)[.。!]?\s*$|^(?:storyteller\s+announced?:?\s*)?(?:game\s+(?:ended|over)|match\s+ended)[.。!]?\s*$/iu

const DEATH_TEXT_RE = /(?:死亡|被处决|处决|被杀|杀死了|杀害了|自杀|\bdied\b|\bexecuted\b|\bkilled\b)/iu
const REVIVE_TEXT_RE = /(?:复活|起死回生|\brevived\b|\bresurrected\b)/iu
const ALIGN_TO_EVIL_RE = /(?:变为|变成了|变成|转为|转为了|转换成|成为|成为了|现在是)邪恶(?:阵营)?|\b(?:turn(?:s|ed)?|becomes?|became|is\s+now)\s+evil\b/iu
const ALIGN_TO_GOOD_RE = /(?:变为|变成了|变成|转为|转为了|转换成|成为|成为了|现在是)善良(?:阵营)?|\b(?:turn(?:s|ed)?|becomes?|became|is\s+now)\s+good\b/iu
const PLAYER_REF_RE = /@#([a-zA-Z0-9._:-]+)/g
const NEGATED_DEATH_RE = /(?:未能|没有|不会|未被|免于|避免|阻止)(?:死亡|被处决|被杀|杀死)|\b(?:did not|didn't|won't|fails? to|failed to)\s+(?:die|kill|execute)\b/iu

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex')
}

function stripColorMarkup(text: string): string {
  return text.includes('[#') ? text.replace(COLOR_TAG_RE, '$1') : text
}

function isNegated(segment: string, index: number): boolean {
  return NEGATION_BEFORE_SUBJECT_RE.test(segment.slice(0, index))
}

function parseSubClauseOutcome(segment: string): EffectiveWinner | null {
  const trimmed = segment.trim()
  if (!trimmed) return null
  if (DRAW_RE.test(trimmed) && !DRAW_NEGATION_RE.test(trimmed)) return 'draw'
  if (TERMINATED_RE.test(trimmed)) return 'ended'

  const good = GOOD_WIN_RE.exec(trimmed)
  const goodOk = good !== null && !isNegated(trimmed, good.index)
  const evil = EVIL_WIN_RE.exec(trimmed)
  const evilOk = evil !== null && !isNegated(trimmed, evil.index)

  if (goodOk && evilOk) return good.index >= evil.index ? 'good' : 'evil'
  if (goodOk) return 'good'
  if (evilOk) return 'evil'
  return null
}

function parseOutcomeFromText(rawText: string | undefined): EffectiveWinner | null {
  if (!rawText) return null
  const plain = stripColorMarkup(rawText).trim()
  if (!plain) return null
  const sentences = plain.split(/[\n。！？!?;；]+/u).map((s) => s.trim()).filter(Boolean)
  let latest: EffectiveWinner | null = null

  for (const sentence of sentences) {
    const explicit = /(?:游戏结束|宣布|\bgame\s+over\b|\bannounced?\b)/iu.test(sentence)
    if (HYPOTHETICAL_PREFIX_RE.test(sentence) && !explicit) continue

    const subs = sentence.split(/[，,]+/u).map((c) => c.trim()).filter(Boolean)
    let hit: EffectiveWinner | null = null
    if (subs.length > 1) {
      for (const sub of subs) {
        const subHit = parseSubClauseOutcome(sub)
        if (subHit) hit = subHit
      }
      if (!hit) hit = parseSubClauseOutcome(sentence)
    } else {
      hit = parseSubClauseOutcome(sentence)
    }
    if (!hit && BARE_GAME_END_RE.test(sentence)) hit = 'ended'
    if (hit) latest = hit
  }
  return latest
}

function orderEvents(phases: RawPhase[], events: RawEvent[]): RawEvent[] {
  if (events.length <= 1) return events.slice()
  const ordered: RawEvent[] = []
  const seen = new Set<string>()
  for (const phase of phases) {
    for (const evt of events) {
      if (evt.phaseId === phase.id) {
        ordered.push(evt)
        seen.add(evt.id)
      }
    }
  }
  for (const evt of events) {
    if (!seen.has(evt.id)) ordered.push(evt)
  }
  return ordered
}

function resolveEffectiveWinner(match: RawMatch, orderedEvents: RawEvent[]): EffectiveWinner {
  const storedWinner = match.outcome?.winner
  const storedNote = match.outcome?.note?.trim() ?? ''
  const mapStored = (): EffectiveWinner => {
    if (storedWinner === 'good') return 'good'
    if (storedWinner === 'evil') return 'evil'
    if (storedWinner === 'other') {
      if (storedNote === '平局') return 'draw'
      if (!storedNote || storedNote === '已结束' || storedNote === '已终止') return 'ended'
      return 'custom'
    }
    return 'ongoing'
  }

  if (match.meta?.outcomeSource === 'manual' && storedWinner && storedWinner !== 'unset') {
    return mapStored()
  }
  let fromEvents: EffectiveWinner | null = null
  for (const evt of orderedEvents) {
    const parsed = parseOutcomeFromText(evt.text)
    if (parsed) fromEvents = parsed
  }
  if (fromEvents) return fromEvents
  return mapStored()
}

function resolvePlayerBucket(count: number): PlayerBucket {
  if (count < 5) return 'lt5'
  if (count <= 6) return '5-6'
  if (count <= 9) return '7-9'
  if (count <= 12) return '10-12'
  return '13+'
}

function defaultAlignmentForFaction(faction: string): 'good' | 'evil' | 'unknown' {
  if (faction === 'townsfolk' || faction === 'outsider') return 'good'
  if (faction === 'minion' || faction === 'demon') return 'evil'
  return 'unknown'
}

function extractRefPlayerIds(text: string): string[] {
  const ids: string[] = []
  PLAYER_REF_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = PLAYER_REF_RE.exec(text)) !== null) {
    if (m[1]) ids.push(m[1])
  }
  return ids
}

function applyEventStateToMaps(
  evt: RawEvent,
  validIds: ReadonlySet<string>,
  deadMap: Map<string, boolean>,
  lastDeadEventId: Map<string, string>,
  alignMap: Map<string, 'good' | 'evil'>,
): void {
  if (Array.isArray(evt.statusApply)) {
    for (const patch of evt.statusApply) {
      if (patch.statusId === 'dead' && patch.playerId && validIds.has(patch.playerId)) {
        deadMap.set(patch.playerId, patch.op !== 'remove')
        lastDeadEventId.set(patch.playerId, evt.id)
      }
    }
  }
  const plain = stripColorMarkup(evt.text ?? '')
  const clauses = plain.split(/[\n。！？!?;；，,]+/u).map((c) => c.trim()).filter(Boolean)
  let sawLifeText = false
  for (const clause of clauses) {
    const refIds = extractRefPlayerIds(clause).filter((id) => validIds.has(id))
    const fallbackTargets = (evt.targetPlayerIds ?? evt.actorPlayerIds ?? []).filter((id) =>
      validIds.has(id),
    )
    const recipients = refIds.length > 0 ? refIds : fallbackTargets
    if (recipients.length === 0) continue

    if (REVIVE_TEXT_RE.test(clause)) {
      sawLifeText = true
      for (const pid of recipients) {
        deadMap.set(pid, false)
        lastDeadEventId.set(pid, evt.id)
      }
    } else if (DEATH_TEXT_RE.test(clause) && !NEGATED_DEATH_RE.test(clause)) {
      sawLifeText = true
      const targets =
        /(?:杀死了|杀害了|处决了|\bkilled\b|\bexecuted\b)/iu.test(clause) && refIds.length >= 2
          ? refIds.slice(1)
          : recipients
      for (const pid of targets) {
        deadMap.set(pid, true)
        lastDeadEventId.set(pid, evt.id)
      }
    }
    if (ALIGN_TO_EVIL_RE.test(clause)) {
      for (const pid of recipients) alignMap.set(pid, 'evil')
    } else if (ALIGN_TO_GOOD_RE.test(clause)) {
      for (const pid of recipients) alignMap.set(pid, 'good')
    }
  }

  if (!sawLifeText && (evt.typeId === 'death' || evt.typeId === 'execute' || evt.typeId === 'revive')) {
    const targets = (evt.targetPlayerIds ?? evt.actorPlayerIds ?? []).filter((id) =>
      validIds.has(id),
    )
    const isDead = evt.typeId !== 'revive'
    for (const pid of targets) {
      deadMap.set(pid, isDead)
      lastDeadEventId.set(pid, evt.id)
    }
  }
}

function applyManualDeadOverrides(
  meta: Record<string, unknown> | undefined,
  deadMap: Map<string, boolean>,
  lastDeadEventId: Map<string, string>,
): void {
  const overrides = meta?.playerStatusOverrides
  if (typeof overrides !== 'object' || overrides === null || Array.isArray(overrides)) return
  for (const [playerId, entryMap] of Object.entries(overrides as Record<string, unknown>)) {
    if (typeof entryMap !== 'object' || entryMap === null || Array.isArray(entryMap)) continue
    const deadEntry = (entryMap as Record<string, unknown>).dead
    if (typeof deadEntry !== 'object' || deadEntry === null || Array.isArray(deadEntry)) continue
    const { active, overridesLogEventId } = deadEntry as {
      active?: unknown
      overridesLogEventId?: unknown
    }
    if (typeof active !== 'boolean') continue
    const latestLogId = lastDeadEventId.get(playerId)
    if (!latestLogId || latestLogId === overridesLogEventId) {
      deadMap.set(playerId, active)
    }
  }
}

function normalizeScriptIdentity(script: RawScript): {
  scriptKey: string
  scriptNameZh: string
  scriptNameEn: string
  scriptOrigin: 'official' | 'custom'
  isOfficialScript: boolean
  scriptFingerprint: string
  scriptVersion: string | null
} {
  const roles = Array.isArray(script.roles) ? script.roles : []
  const roleKeys = roles
    .map((r) => `${cleanRoleKey(r.id) || r.name.trim().toLowerCase()}:${r.faction ?? 'unknown'}`)
    .sort()
  const scriptFingerprint = sha256Hex(roleKeys.join('|')).slice(0, 16)
  const rawVersion =
    typeof script.version === 'string' && script.version.trim()
      ? script.version.trim().slice(0, 64)
      : null

  const official = resolveOfficialEdition(script)
  if (official) {
    return {
      scriptKey: `official:${official.id}`,
      scriptNameZh: official.nameZh,
      scriptNameEn: official.nameEn,
      scriptOrigin: 'official',
      isOfficialScript: true,
      scriptFingerprint,
      scriptVersion: rawVersion,
    }
  }

  const rawName = (script.name ?? '').trim() || '未命名剧本'
  const normName = rawName.toLowerCase().replace(/\s+/g, '')
  return {
    scriptKey: `custom:${sha256Hex(normName).slice(0, 16)}`,
    scriptNameZh: rawName,
    scriptNameEn: rawName,
    scriptOrigin: 'custom',
    isOfficialScript: false,
    scriptFingerprint,
    scriptVersion: rawVersion,
  }
}

/** Extract anonymized statistical facts from stored Match JSON + ScriptSnapshot JSON. */
export function extractMatchFacts(
  matchBodyJson: string,
  scriptSnapshotJson: string,
  fallbackCreatedAt: string,
): ExtractedMatchFacts | null {
  let match: RawMatch
  let script: RawScript
  try {
    match = JSON.parse(matchBodyJson) as RawMatch
    script = JSON.parse(scriptSnapshotJson) as RawScript
  } catch {
    return null
  }
  if (!match || typeof match !== 'object' || !script || typeof script !== 'object') {
    return null
  }

  const createdMs = Date.parse(match.createdAt ?? '')
  const updatedMs = Date.parse(match.updatedAt ?? '')
  const fallbackMs = Date.parse(fallbackCreatedAt)
  const playedMs = Number.isFinite(createdMs)
    ? createdMs
    : Number.isFinite(updatedMs)
      ? updatedMs
      : Number.isFinite(fallbackMs)
        ? fallbackMs
        : Date.now()
  const playedAt = new Date(playedMs).toISOString()
  const playedMonth = playedAt.slice(0, 7)

  const scriptInfo = normalizeScriptIdentity(script)
  const players = Array.isArray(match.players) ? match.players : []
  const phases = Array.isArray(match.phases) ? match.phases : []
  const events = Array.isArray(match.events) ? match.events : []
  const ordered = orderEvents(phases, events)
  const effectiveWinner = resolveEffectiveWinner(match, ordered)
  const isSample = Boolean(match.meta?.isSampleMatch === true)

  const roleById = new Map<string, RawRoleDef>()
  for (const r of Array.isArray(script.roles) ? script.roles : []) {
    if (r && typeof r.id === 'string') roleById.set(r.id, r)
  }

  const validIds = new Set(players.map((p) => p.id))
  const deadMap = new Map<string, boolean>()
  const lastDeadEventId = new Map<string, string>()
  const alignMap = new Map<string, 'good' | 'evil'>()
  for (const evt of ordered) {
    applyEventStateToMaps(evt, validIds, deadMap, lastDeadEventId, alignMap)
  }
  applyManualDeadOverrides(match.meta, deadMap, lastDeadEventId)

  const roleFacts: ExtractedRoleFact[] = []
  for (const seat of players) {
    const initialRoleId = seat.cognitiveOverrideRoleId || seat.roleId
    if (!initialRoleId) continue
    const roleDef = roleById.get(initialRoleId)
    if (!roleDef) continue

    const officialRole = resolveOfficialRole(roleDef)
    const faction = officialRole?.faction ?? roleDef.faction ?? 'unknown'
    const roleNameZh = officialRole?.nameZh ?? (roleDef.name.trim() || roleDef.id)
    const roleNameEn = officialRole?.nameEn ?? roleNameZh
    const roleKey = officialRole
      ? `official:${officialRole.canonicalId}`
      : `custom:${sha256Hex(`${roleNameZh.toLowerCase()}::${faction}`).slice(0, 16)}`

    const finalAlignment = alignMap.get(seat.id) ?? defaultAlignmentForFaction(faction)
    const won: 1 | 0 | null =
      (effectiveWinner === 'good' || effectiveWinner === 'evil') &&
      (finalAlignment === 'good' || finalAlignment === 'evil')
        ? effectiveWinner === finalAlignment
          ? 1
          : 0
        : null
    const survived: 1 | 0 = deadMap.get(seat.id) ? 0 : 1

    roleFacts.push({
      roleKey,
      roleNameZh,
      roleNameEn,
      roleFaction: faction,
      isOfficialRole: officialRole !== null,
      finalAlignment,
      won,
      survived,
    })
  }

  const playerCount = players.length
  const assignedRoleCount = roleFacts.length
  const isEligible =
    !isSample &&
    (effectiveWinner === 'good' || effectiveWinner === 'evil') &&
    playerCount >= 5 &&
    assignedRoleCount >= 5

  const sortedRoleKeys = roleFacts.map((r) => r.roleKey).sort()
  const dedupeSignature = sha256Hex(
    `${playedAt.slice(0, 10)}|${scriptInfo.scriptKey}|${playerCount}|${effectiveWinner}|${sortedRoleKeys.join(',')}`,
  ).slice(0, 32)

  return {
    playedAt,
    playedMonth,
    playerCount,
    playerBucket: resolvePlayerBucket(playerCount),
    assignedRoleCount,
    effectiveWinner,
    scriptKey: scriptInfo.scriptKey,
    scriptNameZh: scriptInfo.scriptNameZh,
    scriptNameEn: scriptInfo.scriptNameEn,
    scriptOrigin: scriptInfo.scriptOrigin,
    scriptFingerprint: scriptInfo.scriptFingerprint,
    scriptVersion: scriptInfo.scriptVersion,
    isOfficialScript: scriptInfo.isOfficialScript,
    isEligible,
    dedupeSignature,
    roles: roleFacts,
  }
}
