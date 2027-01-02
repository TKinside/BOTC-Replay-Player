import {
  PLAYER_STATUS_OVERRIDES_META_KEY,
  type ManualPlayerStatusOverrides,
  type ManualStatusOverrideEntry,
  type Match,
  type RoleDef,
  type StatusSourceAttribution,
} from '@/domain'
import { cleanRoleId } from '@/adapters/script/normalize'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { lookupCuratedRoleSpec } from './curatedRoleSuggestions'
import {
  parseLogText,
  stripTextColorMarkup,
} from './customTextCompose'
import { resolveSubjectClauses } from './logSubjectParse'
import {
  derivePlayerTimeline,
  extractPlayerStateChanges,
  isPreacherLoseOwnAbilityClause,
  LOSE_OWN_ABILITY_TEST_RE,
  RESTORE_OWN_ABILITY_TEST_RE,
  type EffectivePlayer,
  type PlayerTimeline,
} from './playerTimeline'
import { localizeRoleName } from './roleLocalization'
import {
  BUILTIN_STATUS_COLORS,
  buildCustomStatusColorMap,
  resolveCustomStatusColor,
  type ColoredStatusTag,
  type StatusColorSpec,
} from './statusColors'

export type BuiltinConditionId = 'poisoned' | 'drunk' | 'mad'

export const BUILTIN_CONDITION_LABELS: Record<BuiltinConditionId, string> = {
  poisoned: '中毒',
  drunk: '醉酒',
  mad: '疯狂',
}

export const BUILTIN_CONDITION_LABELS_EN: Record<BuiltinConditionId, string> = {
  poisoned: 'Poisoned',
  drunk: 'Drunk',
  mad: 'Mad',
}

export function getBuiltinConditionLabel(
  id: BuiltinConditionId,
  locale?: AppLocale,
): string {
  return (locale ?? getCurrentLocale()) === 'en'
    ? BUILTIN_CONDITION_LABELS_EN[id]
    : BUILTIN_CONDITION_LABELS[id]
}

export const DEAD_STATUS_KEY = 'dead'
export const FAKE_DEAD_STATUS_KEY = 'fake-dead'
export const LIVING_CORPSE_STATUS_KEY = 'living-corpse'
export const CUSTOM_STATUS_PREFIX = 'custom:'
export const ONCE_USED_STATUS_PREFIX = 'once-used:'
export const NO_ABILITY_STATUS_LABEL = '失能'
export const NO_ABILITY_STATUS_KEY = `${CUSTOM_STATUS_PREFIX}${NO_ABILITY_STATUS_LABEL}`

const DEATH_STATE_KEYS = [
  DEAD_STATUS_KEY,
  FAKE_DEAD_STATUS_KEY,
  LIVING_CORPSE_STATUS_KEY,
] as const

export type PlayerDeathState =
  | 'alive'
  | 'dead'
  | 'fake-dead'
  | 'living-corpse'

export function localizeCustomStatusLabel(
  label: string,
  locale?: AppLocale,
): string {
  const trimmed = label.trim()
  if (
    trimmed === NO_ABILITY_STATUS_LABEL &&
    (locale ?? getCurrentLocale()) === 'en'
  ) {
    return 'No Ability'
  }
  return trimmed
}

export function customStatusKey(label: string): string {
  return `${CUSTOM_STATUS_PREFIX}${label.trim()}`
}

export function parseCustomStatusKey(key: string): string | undefined {
  if (!key.startsWith(CUSTOM_STATUS_PREFIX)) return undefined
  const label = key.slice(CUSTOM_STATUS_PREFIX.length).trim()
  return label || undefined
}

export function onceUsedStatusKey(abilityKey: string): string {
  return `${ONCE_USED_STATUS_PREFIX}${abilityKey.trim()}`
}

export function isOnceUsedStatusKey(key: string): boolean {
  return key.startsWith(ONCE_USED_STATUS_PREFIX)
}

export interface PlayerLiveStatus {
  dead: boolean
  /** True when alive in the real grimoire but shown dead in Town Square (mutually exclusive with `dead` and `livingCorpse`). */
  fakeDead?: boolean
  /** True when dead in the real grimoire but shown alive in Town Square (mutually exclusive with `dead` and `fakeDead`). */
  livingCorpse?: boolean
  conditions: BuiltinConditionId[]
  customStatuses: string[]
  /** True when at least one active or suppressed status comes from a manual override. */
  hasManualOverride: boolean
  /** Optional source attribution list keyed by status key (`poisoned`, `drunk`, `mad`, `custom:...`). */
  statusSources?: Record<string, StatusSourceAttribution[]>
}

/** True when the player is dead in the real grimoire (`dead` or `livingCorpse`). */
export function isRealGrimoireDead(status?: PlayerLiveStatus): boolean {
  return Boolean(status?.dead || status?.livingCorpse)
}

/** True when the player appears dead in Town Square (`dead` or `fakeDead`). */
export function isTownSquareDead(status?: PlayerLiveStatus): boolean {
  return Boolean(status?.dead || status?.fakeDead)
}

/** Resolve mutually exclusive death state (`alive` / `dead` / `fake-dead` / `living-corpse`). */
export function resolvePlayerDeathState(
  status?: PlayerLiveStatus,
): PlayerDeathState {
  if (status?.dead) return 'dead'
  if (status?.fakeDead) return 'fake-dead'
  if (status?.livingCorpse) return 'living-corpse'
  return 'alive'
}

export interface ManualStatusSourceInput {
  sourcePlayerId?: string
  sourceRoleId?: string
  sourceRoleName?: string
}

export type LinkedStatusWarningReason =
  | 'source-dead'
  | 'source-role-changed'
  | 'source-interfered'

export interface LinkedStatusWarning {
  id: string
  targetPlayerId: string
  targetPlayerName: string
  statusKey: string
  statusLabel: string
  sourcePlayerId: string
  sourcePlayerName: string
  sourceRoleId?: string
  sourceRoleName?: string
  currentSourceRoleId?: string
  currentSourceRoleName?: string
  sourceInterferenceLabels?: string[]
  reason: LinkedStatusWarningReason
  message: string
  sourceEventId?: string
  sourceKind: 'log' | 'manual'
}

export interface PlayerStatusSyncResult {
  byPlayerId: Map<string, PlayerLiveStatus>
  /** Chronological player status snapshot immediately before each event runs. */
  statusBeforeEvent: Map<string, Map<string, PlayerLiveStatus>>
  /** Match-scoped collision-free color assignment for every custom status label. */
  customStatusColors: Map<string, StatusColorSpec>
  /** Latest event ID (in phase order) that touched each `(playerId, statusKey)` in log text/statusApply. */
  logLastEventByKey: Map<string, Map<string, string | undefined>>
  /** Derived active state from logs alone before manual overrides. */
  logActiveByKey: Map<string, Map<string, boolean>>
}

/** Collect active non-death status anomaly labels in display order (builtin then custom). */
export function formatPlayerStatusLabels(
  status?: PlayerLiveStatus,
  locale?: AppLocale,
): string[] {
  if (!status) return []
  const labels: string[] = status.conditions.map((id) =>
    getBuiltinConditionLabel(id, locale),
  )
  for (const custom of status.customStatuses) {
    const trimmed = localizeCustomStatusLabel(custom, locale)
    if (trimmed && !labels.includes(trimmed)) {
      labels.push(trimmed)
    }
  }
  return labels
}

/** Collect active non-death status tags paired with their exact round-table color specs. */
export function formatPlayerStatusTags(
  status?: PlayerLiveStatus,
  customColorMap?: ReadonlyMap<string, StatusColorSpec>,
  locale?: AppLocale,
): ColoredStatusTag[] {
  if (!status) return []
  const tags: ColoredStatusTag[] = status.conditions.map((id) => ({
    key: id,
    label: getBuiltinConditionLabel(id, locale),
    color: BUILTIN_STATUS_COLORS[id],
  }))
  const seenLabels = new Set(tags.map((t) => t.label))
  for (const custom of status.customStatuses) {
    const rawTrimmed = custom.trim()
    const displayLabel = localizeCustomStatusLabel(rawTrimmed, locale)
    if (!displayLabel || seenLabels.has(displayLabel)) continue
    seenLabels.add(displayLabel)
    tags.push({
      key: customStatusKey(rawTrimmed),
      label: displayLabel,
      color: resolveCustomStatusColor(rawTrimmed, customColorMap),
    })
  }
  return tags
}

/** Format active status anomalies as `[状态1 状态2]`, or empty string if none. */
export function formatPlayerStatusBracket(
  status?: PlayerLiveStatus,
  locale?: AppLocale,
): string {
  const labels = formatPlayerStatusLabels(status, locale)
  return labels.length > 0 ? `[${labels.join(' ')}]` : ''
}

const SUMMARY_LINE_PREFIXES = [
  '昨晚',
  '昨天夜里',
  '当前场上',
  '尚未经历夜晚',
  '场上 ',
  'Last night',
  'Alive players',
  'Living players',
  'No night phase',
  'Dead players',
] as const

const DEATH_NEGATION_RE =
  /(?:不会死亡|没有死亡|未死亡|免于死亡|未死|试图|尝试|未能|没能|没有被杀死|未被处决|未死于)|\b(?:did not die|didn't die|was not killed|wasn't killed|were not killed|does not die|doesn't die|cannot die|can't die|survived|did not die from execution|tried to kill|attempted to kill|failed to kill)\b/i
const ACTIVE_LIST_CONN_RE = /^(?:[、和与及]|\s*(?:和|与|,|and|&)\s*)$/i
const ACTIVE_KILL_VERB_RE =
  /^(?:杀死|杀害|击杀|刀杀|刀|斩杀|毒死|炸死|带走|处决)了?\s*$/
const ACTIVE_KILL_VERB_EN_RE = /^(?:killed|slayed|slain|executed)\s*$/i
const ACTIVE_REVIVE_VERB_RE = /^复活了?\s*$/
const ACTIVE_REVIVE_VERB_EN_RE = /^(?:revived|resurrected)\s*$/i
const ACTIVE_POISON_VERB_RE = /^(?:投毒|下毒|毒害|毒)了?\s*$/
const ACTIVE_POISON_VERB_EN_RE = /^poisoned\s*$/i
const IMPERSONAL_KILL_BEFORE_RE =
  /(?:^|[，,。；;：:\s])(?:说书人(?:宣布)?|今日|白天|当晚|夜晚|最终)?(?:处决了|杀死了|杀害了|击杀了|带走了|毒死了)\s*$/
const IMPERSONAL_REVIVE_BEFORE_RE =
  /(?:^|[，,。；;：:\s])(?:说书人(?:宣布)?|今日|白天|当晚|夜晚|最终)?复活了\s*$/
const STATUS_NEGATION_RE = /(?:未|没有|不会|不再|解除)/
const FAKE_DEAD_CLEAR_RE =
  /^(?:解除假死|不再假死|退出假死(?:状态)?|(?:is\s+)?no\s+longer\s+fake[\s-]?dead|cleared\s+fake[\s-]?death)/i
const FAKE_DEAD_ACTIVE_RE =
  /^(?:(?:首次|再次|又)?(?:假死了?|进入(?:了)?假死(?:状态)?|处于假死(?:状态)?|(?:被)?标记为假死)(?:$|[\s，,。：:(（])|首次死亡\s*[，,]\s*实际仍存活|(?:(?:first\s+)?fake[\s-]?died|faked\s+death|entered\s+fake[\s-]?death|is\s+fake[\s-]?dead|(?:was\s+)?marked\s+(?:as\s+)?fake[\s-]?dead|died\s+for\s+the\s+first\s+time,\s*but\s+remains\s+alive\s+while\s+registering\s+as\s+dead)(?:$|[\s.,;:(!?]))/i
const LIVING_CORPSE_CLEAR_RE =
  /^(?:解除活尸(?:状态)?|不再(?:是|处于)活尸(?:状态)?|退出活尸(?:状态)?|(?:is\s+)?no\s+longer\s+(?:a\s+)?living[\s-]?corpse|cleared\s+living[\s-]?corpse)/i
const LIVING_CORPSE_ACTIVE_RE =
  /^(?:(?:首次|再次|又)?(?:进入(?:了)?活尸(?:状态)?|处于活尸(?:状态)?|(?:被)?标记为活尸|(?:成为|转为|变为)(?:了)?活尸|活尸状态)(?:$|[\s，,。：:(（])|(?:entered\s+(?:a\s+)?living[\s-]?corpse(?:\s+state)?|became\s+(?:a\s+)?living[\s-]?corpse|is\s+(?:a\s+)?living[\s-]?corpse|(?:was\s+)?marked\s+(?:as\s+)?(?:a\s+)?living[\s-]?corpse|living[\s-]?corpse(?:\s+state)?)(?:$|[\s.,;:(!?]))/i
const CAUSATIVE_PRIOR_CLAUSE_RE =
  /(?:使|令|让|导致|造成|选择|选了|指定|指向|对|向|发动|使用|触发|保护|投毒|下毒|灌醉|致疯|拜访|反刍|chose|selected|picked|made|caused|targeted|protected|used|poisoned|drunk)/i
const LEADING_CAUSE_BEFORE_PLAYER_RE =
  /(?:^|[，,。；;：:\s])(?:因为|由于|因|受|due\s+to|because\s+of|from)\s*$/i
const LEADING_CAUSE_AFTER_PLAYER_RE =
  /^(?:的)?(?:能力|技能|效果|影响|'s\s+(?:ability|power|effect)|’s\s+(?:ability|power|effect))/i

function collectForwardPlayerGroup(
  segments: ReturnType<typeof parseLogText>,
  startIdx: number,
): { playerIds: string[]; endIdx: number } {
  const first = segments[startIdx]
  if (first?.kind !== 'player') return { playerIds: [], endIdx: startIdx }
  const playerIds: string[] = [first.player.id]
  let idx = startIdx
  while (idx + 2 < segments.length) {
    const conn = segments[idx + 1]
    const nextPlayer = segments[idx + 2]
    if (
      conn?.kind !== 'text' ||
      nextPlayer?.kind !== 'player' ||
      !ACTIVE_LIST_CONN_RE.test(conn.value)
    ) {
      break
    }
    if (!playerIds.includes(nextPlayer.player.id)) {
      playerIds.push(nextPlayer.player.id)
    }
    idx += 2
  }
  return { playerIds, endIdx: idx }
}

function trailingClauseAfterTarget(
  segments: ReturnType<typeof parseLogText>,
  endPlayerIdx: number,
): string {
  const next = segments[endPlayerIdx + 1]
  if (next?.kind !== 'text') return ''
  return next.value.split(/[。！？\n]/)[0] ?? next.value
}
const GAIN_CUSTOM_STATUS_RE =
  /^(?:获得(?:以下)?状态[：:]\s*(?:【([^】]+)】|「([^」]+)」|([^\s，,。；;！!？?]+))|gained\s+status[：:]?\s*(?:\[([^\]]+)\]|"([^"]+)"|'([^']+)'|([^\s.,;]+)))/i
const RELEASE_CUSTOM_STATUS_RE =
  /^(?:解除(?:以下)?状态[：:]\s*(?:【([^】]+)】|「([^」]+)」|([^\s，,。；;！!？?]+))|解除「([^」]+)」状态|cleared\s+status[：:]?\s*(?:\[([^\]]+)\]|"([^"]+)"|'([^']+)'|“([^”]+)”|([^\s.,;]+)))/i

function extractMatchedCustomStatus(
  match: RegExpMatchArray | null,
): string | undefined {
  if (!match) return undefined
  for (let i = 1; i < match.length; i += 1) {
    const val = match[i]?.trim()
    if (val) return val
  }
  return undefined
}

function isSummaryReportText(plain: string): boolean {
  const trimmed = plain.trim()
  if (!trimmed) return false
  return SUMMARY_LINE_PREFIXES.some((prefix) => trimmed.startsWith(prefix))
}

function isValidOverrideEntry(
  raw: unknown,
): raw is ManualStatusOverrideEntry {
  return (
    typeof raw === 'object' &&
    raw !== null &&
    typeof (raw as ManualStatusOverrideEntry).active === 'boolean'
  )
}

/** Read typed manual overrides safely from `match.meta.playerStatusOverrides`. */
export function readManualPlayerStatusOverrides(
  match: Match,
): ManualPlayerStatusOverrides {
  const raw = match.meta?.[PLAYER_STATUS_OVERRIDES_META_KEY]
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {}
  }
  const out: ManualPlayerStatusOverrides = {}
  for (const [playerId, rawMap] of Object.entries(raw)) {
    if (typeof rawMap !== 'object' || rawMap === null || Array.isArray(rawMap)) {
      continue
    }
    const cleanMap: Record<string, ManualStatusOverrideEntry> = {}
    for (const [key, entry] of Object.entries(rawMap)) {
      if (!isValidOverrideEntry(entry)) continue
      const cleaned: ManualStatusOverrideEntry = { active: entry.active }
      if (entry.overridesLogEventId) {
        cleaned.overridesLogEventId = entry.overridesLogEventId
      }
      if (typeof entry.sourcePlayerId === 'string' && entry.sourcePlayerId.trim()) {
        cleaned.sourcePlayerId = entry.sourcePlayerId.trim()
      }
      if (typeof entry.sourceRoleId === 'string' && entry.sourceRoleId.trim()) {
        cleaned.sourceRoleId = entry.sourceRoleId.trim()
      }
      if (typeof entry.sourceRoleName === 'string' && entry.sourceRoleName.trim()) {
        cleaned.sourceRoleName = entry.sourceRoleName.trim()
      }
      cleanMap[key] = cleaned
    }
    if (Object.keys(cleanMap).length > 0) {
      out[playerId] = cleanMap
    }
  }
  return out
}

function orderEventsByPhases(match: Match): Match['events'] {
  const ordered: Match['events'] = []
  const seen = new Set<string>()
  for (const phase of match.phases) {
    for (const ev of match.events) {
      if (ev.phaseId !== phase.id) continue
      ordered.push(ev)
      seen.add(ev.id)
    }
  }
  for (const ev of match.events) {
    if (!seen.has(ev.id)) ordered.push(ev)
  }
  return ordered
}

function leadingClause(text: string): string {
  const sentence = text.split(/[。！？\n]/)[0] ?? text
  return sentence.split(/[，,；;]/)[0] ?? sentence
}

function isTrackedAttributionStatusKey(key: string): boolean {
  return (
    key === 'poisoned' ||
    key === 'drunk' ||
    key === 'mad' ||
    key.startsWith(CUSTOM_STATUS_PREFIX)
  )
}

function buildLogSourceAttribution(
  eventId: string,
  sourcePlayerId: string | undefined,
  eventPlayers: readonly EffectivePlayer[],
  rolesById: ReadonlyMap<string, RoleDef>,
  fallbackRole?: { roleId?: string; roleName?: string },
): StatusSourceAttribution {
  const attr: StatusSourceAttribution = {
    sourceEventId: eventId,
    sourceKind: 'log',
  }
  if (sourcePlayerId) {
    attr.sourcePlayerId = sourcePlayerId
    const sp = eventPlayers.find((p) => p.id === sourcePlayerId)
    const trueRoleId = sp?.cognitiveOverrideRoleId ?? sp?.roleId
    if (trueRoleId) {
      attr.sourceRoleId = trueRoleId
      const roleDef = rolesById.get(trueRoleId)
      if (roleDef?.name) attr.sourceRoleName = roleDef.name
    }
  } else if (fallbackRole?.roleId || fallbackRole?.roleName) {
    if (fallbackRole.roleId) attr.sourceRoleId = fallbackRole.roleId
    if (fallbackRole.roleName) attr.sourceRoleName = fallbackRole.roleName
  }
  return attr
}

function upsertAttributionList(
  list: StatusSourceAttribution[],
  next: StatusSourceAttribution,
): StatusSourceAttribution[] {
  const byEventIdx =
    next.sourceEventId !== undefined
      ? list.findIndex((item) => item.sourceEventId === next.sourceEventId)
      : -1
  if (byEventIdx >= 0) {
    const prev = list[byEventIdx]!
    const merged: StatusSourceAttribution = {
      sourceKind: next.sourceKind,
      ...(next.sourceEventId ? { sourceEventId: next.sourceEventId } : {}),
      ...(next.sourcePlayerId ?? prev.sourcePlayerId
        ? { sourcePlayerId: next.sourcePlayerId ?? prev.sourcePlayerId }
        : {}),
      ...(next.sourceRoleId ?? prev.sourceRoleId
        ? { sourceRoleId: next.sourceRoleId ?? prev.sourceRoleId }
        : {}),
      ...(next.sourceRoleName ?? prev.sourceRoleName
        ? { sourceRoleName: next.sourceRoleName ?? prev.sourceRoleName }
        : {}),
    }
    const copy = list.slice()
    copy[byEventIdx] = merged
    return copy
  }

  if (next.sourcePlayerId) {
    const byPlayerIdx = list.findIndex(
      (item) =>
        item.sourceKind === next.sourceKind &&
        item.sourcePlayerId === next.sourcePlayerId,
    )
    if (byPlayerIdx >= 0) {
      const copy = list.slice()
      copy[byPlayerIdx] = next
      return copy
    }
  }

  return [...list, next]
}

function recordLogStatus(
  activeByPlayer: Map<string, Map<string, boolean>>,
  lastEventByPlayer: Map<string, Map<string, string | undefined>>,
  playerId: string,
  statusKey: string,
  active: boolean,
  eventId: string,
  sourcesByPlayer?: Map<string, Map<string, StatusSourceAttribution[]>>,
  attribution?: StatusSourceAttribution,
): void {
  let activeMap = activeByPlayer.get(playerId)
  if (!activeMap) {
    activeMap = new Map()
    activeByPlayer.set(playerId, activeMap)
  }
  activeMap.set(statusKey, active)

  let eventMap = lastEventByPlayer.get(playerId)
  if (!eventMap) {
    eventMap = new Map()
    lastEventByPlayer.set(playerId, eventMap)
  }
  eventMap.set(statusKey, eventId)

  if (sourcesByPlayer && isTrackedAttributionStatusKey(statusKey)) {
    let sourceMap = sourcesByPlayer.get(playerId)
    if (!sourceMap) {
      sourceMap = new Map()
      sourcesByPlayer.set(playerId, sourceMap)
    }
    if (!active) {
      sourceMap.delete(statusKey)
    } else if (attribution) {
      const existing = sourceMap.get(statusKey) ?? []
      sourceMap.set(statusKey, upsertAttributionList(existing, attribution))
    }
  }
}

function recordLogDeathState(
  activeByPlayer: Map<string, Map<string, boolean>>,
  lastEventByPlayer: Map<string, Map<string, string | undefined>>,
  playerId: string,
  nextState: PlayerDeathState,
  eventId: string,
): void {
  recordLogStatus(
    activeByPlayer,
    lastEventByPlayer,
    playerId,
    DEAD_STATUS_KEY,
    nextState === 'dead',
    eventId,
  )
  recordLogStatus(
    activeByPlayer,
    lastEventByPlayer,
    playerId,
    FAKE_DEAD_STATUS_KEY,
    nextState === 'fake-dead',
    eventId,
  )
  recordLogStatus(
    activeByPlayer,
    lastEventByPlayer,
    playerId,
    LIVING_CORPSE_STATUS_KEY,
    nextState === 'living-corpse',
    eventId,
  )
}

function findLeadingCauseSource(
  segments: ReturnType<typeof parseLogText>,
  beforeSegIdx: number,
): { sourcePlayerId?: string; sourceRoleId?: string; sourceRoleName?: string } | undefined {
  for (let i = Math.min(beforeSegIdx - 1, segments.length - 2); i >= 1; i -= 1) {
    const prev = segments[i - 1]
    const curr = segments[i]
    const next = segments[i + 1]
    if (prev?.kind !== 'text' || !LEADING_CAUSE_BEFORE_PLAYER_RE.test(prev.value)) {
      continue
    }
    if (next?.kind !== 'text' || !LEADING_CAUSE_AFTER_PLAYER_RE.test(next.value.replace(/^\s+/, ''))) {
      continue
    }
    if (curr?.kind === 'player') {
      return { sourcePlayerId: curr.player.id }
    }
    if (curr?.kind === 'role') {
      return { sourceRoleId: curr.role.id, sourceRoleName: curr.role.name }
    }
  }
  return undefined
}

function resolveClauseSourceAttribution(params: {
  event: Match['events'][number]
  targetPlayerId: string
  causePlayerId?: string
  explicitSourcePlayerId?: string
  priorCausativePlayerId?: string
  leadingCause?: { sourcePlayerId?: string; sourceRoleId?: string; sourceRoleName?: string }
  eventPlayers: readonly EffectivePlayer[]
  rolesById: ReadonlyMap<string, RoleDef>
}): StatusSourceAttribution {
  const {
    event,
    targetPlayerId,
    causePlayerId,
    explicitSourcePlayerId,
    priorCausativePlayerId,
    leadingCause,
    eventPlayers,
    rolesById,
  } = params
  const externalActor = event.actorPlayerIds?.find(
    (id) => Boolean(id) && id !== targetPlayerId,
  )
  const sourcePlayerId =
    explicitSourcePlayerId ??
    causePlayerId ??
    externalActor ??
    (priorCausativePlayerId && priorCausativePlayerId !== targetPlayerId
      ? priorCausativePlayerId
      : undefined) ??
    (leadingCause?.sourcePlayerId && leadingCause.sourcePlayerId !== targetPlayerId
      ? leadingCause.sourcePlayerId
      : undefined)
  return buildLogSourceAttribution(
    event.id,
    sourcePlayerId,
    eventPlayers,
    rolesById,
    sourcePlayerId || !leadingCause
      ? undefined
      : {
          roleId: leadingCause.sourceRoleId,
          roleName: leadingCause.sourceRoleName,
        },
  )
}

function buildPlayerStatusSnapshot(
  match: Match,
  logActiveByKey: Map<string, Map<string, boolean>>,
  logLastEventByKey: Map<string, Map<string, string | undefined>>,
  logSourcesByKey: Map<string, Map<string, StatusSourceAttribution[]>>,
  overrides: ManualPlayerStatusOverrides,
  playersForLookup: readonly EffectivePlayer[],
  rolesById: ReadonlyMap<string, RoleDef>,
): Map<string, PlayerLiveStatus> {
  const snapshot = new Map<string, PlayerLiveStatus>()
  const playerLookupById = new Map(playersForLookup.map((p) => [p.id, p]))

  for (const player of match.players) {
    const pid = player.id
    const activeMap = logActiveByKey.get(pid) ?? new Map<string, boolean>()
    const lastEventMap =
      logLastEventByKey.get(pid) ?? new Map<string, string | undefined>()
    const sourceMap =
      logSourcesByKey.get(pid) ?? new Map<string, StatusSourceAttribution[]>()
    const manualMap = overrides[pid] ?? {}

    const allKeys = new Set<string>([
      ...activeMap.keys(),
      ...Object.keys(manualMap),
    ])

    let dead = false
    let fakeDead = false
    let livingCorpse = false
    const conditions: BuiltinConditionId[] = []
    const customStatuses: string[] = []
    let hasManualOverride = false
    const statusSources: Record<string, StatusSourceAttribution[]> = {}

    const orderedKeys: string[] = [
      DEAD_STATUS_KEY,
      FAKE_DEAD_STATUS_KEY,
      LIVING_CORPSE_STATUS_KEY,
      'poisoned',
      'drunk',
      'mad',
      ...[...allKeys].filter(
        (k) =>
          k !== DEAD_STATUS_KEY &&
          k !== FAKE_DEAD_STATUS_KEY &&
          k !== LIVING_CORPSE_STATUS_KEY &&
          k !== 'poisoned' &&
          k !== 'drunk' &&
          k !== 'mad',
      ),
    ]

    for (const key of orderedKeys) {
      if (isOnceUsedStatusKey(key)) {
        if (manualMap[key]) {
          hasManualOverride = true
        }
        continue
      }

      const logActive = activeMap.get(key) ?? false
      const logEventId = lastEventMap.get(key)
      const manual = manualMap[key]

      let effective = logActive
      let usedManualActivation = false
      if (manual && manual.overridesLogEventId === logEventId) {
        effective = manual.active
        if (manual.active !== logActive) {
          hasManualOverride = true
        }
        if (
          manual.active &&
          (!logActive ||
            Boolean(
              manual.sourcePlayerId ||
                manual.sourceRoleId ||
                manual.sourceRoleName,
            ))
        ) {
          usedManualActivation = true
        }
      }

      if (!effective) continue
      if (key === DEAD_STATUS_KEY) {
        dead = true
      } else if (key === FAKE_DEAD_STATUS_KEY) {
        fakeDead = true
      } else if (key === LIVING_CORPSE_STATUS_KEY) {
        livingCorpse = true
      } else if (key === 'poisoned' || key === 'drunk' || key === 'mad') {
        conditions.push(key)
      } else {
        const customLabel = parseCustomStatusKey(key)
        if (customLabel) customStatuses.push(customLabel)
      }

      if (isTrackedAttributionStatusKey(key)) {
        if (usedManualActivation && manual) {
          const manualAttr: StatusSourceAttribution = { sourceKind: 'manual' }
          if (manual.sourcePlayerId) {
            manualAttr.sourcePlayerId = manual.sourcePlayerId
            const sp = playerLookupById.get(manual.sourcePlayerId)
            const resolvedRoleId =
              manual.sourceRoleId ?? sp?.cognitiveOverrideRoleId ?? sp?.roleId
            if (resolvedRoleId) manualAttr.sourceRoleId = resolvedRoleId
            const resolvedRoleName =
              manual.sourceRoleName ??
              (resolvedRoleId ? rolesById.get(resolvedRoleId)?.name : undefined)
            if (resolvedRoleName) manualAttr.sourceRoleName = resolvedRoleName
          } else {
            if (manual.sourceRoleId) manualAttr.sourceRoleId = manual.sourceRoleId
            if (manual.sourceRoleName) {
              manualAttr.sourceRoleName = manual.sourceRoleName
            }
          }
          statusSources[key] = [manualAttr]
        } else {
          const fromLog = sourceMap.get(key)
          if (fromLog && fromLog.length > 0) {
            statusSources[key] = fromLog.map((item) => ({ ...item }))
          }
        }
      }
    }

    // Guarantee mutual exclusivity among the three death states (priority: dead > fakeDead > livingCorpse).
    if (dead) {
      fakeDead = false
      livingCorpse = false
    } else if (fakeDead) {
      livingCorpse = false
    }

    const live: PlayerLiveStatus = {
      dead,
      ...(fakeDead ? { fakeDead: true } : {}),
      ...(livingCorpse ? { livingCorpse: true } : {}),
      conditions,
      customStatuses,
      hasManualOverride,
      ...(Object.keys(statusSources).length > 0 ? { statusSources } : {}),
    }

    snapshot.set(pid, live)
  }

  return snapshot
}

/**
 * Derive every seated player's real-time status (shroud death state, builtin conditions
 * `中毒`/`醉酒`/`疯狂`, and arbitrary `custom:*` tags) in phase order, merging manual
 * overrides so newer log events re-apply cleanly on top of older manual toggles.
 */
export function deriveLivePlayerStatuses(
  match: Match,
  precomputedTimeline?: PlayerTimeline,
): PlayerStatusSyncResult {
  const timeline = precomputedTimeline ?? derivePlayerTimeline(match)
  const rolesById = new Map(match.script.roles.map((r) => [r.id, r]))
  const logActiveByKey = new Map<string, Map<string, boolean>>()
  const logLastEventByKey = new Map<string, Map<string, string | undefined>>()
  const logSourcesByKey = new Map<
    string,
    Map<string, StatusSourceAttribution[]>
  >()

  for (const p of match.players) {
    logActiveByKey.set(p.id, new Map())
    logLastEventByKey.set(p.id, new Map())
    logSourcesByKey.set(p.id, new Map())
  }

  const overrides = readManualPlayerStatusOverrides(match)
  const statusBeforeEvent = new Map<string, Map<string, PlayerLiveStatus>>()
  const orderedEvents = orderEventsByPhases(match)
  const orderedCustomLabels: string[] = []

  for (const event of orderedEvents) {
    const eventPlayers =
      timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers
    statusBeforeEvent.set(
      event.id,
      buildPlayerStatusSnapshot(
        match,
        logActiveByKey,
        logLastEventByKey,
        logSourcesByKey,
        overrides,
        eventPlayers,
        rolesById,
      ),
    )

    let sawLifeTextChange = false

    if (event.statusApply && event.statusApply.length > 0) {
      for (const patch of event.statusApply) {
        const isAdd = patch.op === 'add' || patch.op === 'replace'
        if (patch.statusId === 'alive') {
          if (isAdd) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              'alive',
              event.id,
            )
            sawLifeTextChange = true
          }
          continue
        }
        if (patch.statusId === DEAD_STATUS_KEY) {
          if (isAdd) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              'dead',
              event.id,
            )
          } else {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              'alive',
              event.id,
            )
          }
          sawLifeTextChange = true
          continue
        }
        if (patch.statusId === FAKE_DEAD_STATUS_KEY) {
          if (isAdd) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              'fake-dead',
              event.id,
            )
          } else {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              FAKE_DEAD_STATUS_KEY,
              false,
              event.id,
            )
          }
          sawLifeTextChange = true
          continue
        }
        if (patch.statusId === LIVING_CORPSE_STATUS_KEY) {
          if (isAdd) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              'living-corpse',
              event.id,
            )
          } else {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              LIVING_CORPSE_STATUS_KEY,
              false,
              event.id,
            )
          }
          sawLifeTextChange = true
          continue
        }
        if (
          patch.statusId === 'poisoned' ||
          patch.statusId === 'drunk' ||
          patch.statusId === 'mad'
        ) {
          const externalActor = event.actorPlayerIds?.find(
            (id) => Boolean(id) && id !== patch.playerId,
          )
          const attr = isAdd
            ? buildLogSourceAttribution(
                event.id,
                externalActor,
                eventPlayers,
                rolesById,
              )
            : undefined
          recordLogStatus(
            logActiveByKey,
            logLastEventByKey,
            patch.playerId,
            patch.statusId,
            isAdd,
            event.id,
            logSourcesByKey,
            attr,
          )
          continue
        }
        const customLabel = parseCustomStatusKey(patch.statusId)
        if (customLabel) {
          orderedCustomLabels.push(customLabel)
          const externalActor = event.actorPlayerIds?.find(
            (id) => Boolean(id) && id !== patch.playerId,
          )
          const attr = isAdd
            ? buildLogSourceAttribution(
                event.id,
                externalActor,
                eventPlayers,
                rolesById,
              )
            : undefined
          recordLogStatus(
            logActiveByKey,
            logLastEventByKey,
            patch.playerId,
            customStatusKey(customLabel),
            isAdd,
            event.id,
            logSourcesByKey,
            attr,
          )
        }
      }
    }

    const plainText = event.text ? stripTextColorMarkup(event.text) : ''
    if (plainText && !isSummaryReportText(plainText)) {
      const segments = parseLogText(plainText, {
        roles: match.script.roles,
        players: eventPlayers,
      })

      const clauses = resolveSubjectClauses(
        segments,
        match.script.roles,
        eventPlayers,
      )
      const handledTargetSegIndices = new Set<number>()
      let priorCausativePlayerId: string | undefined

      for (const clause of clauses) {
        if (clause.isClaimedAction) continue

        const trimmed = clause.predicateText.replace(/^\s+/, '')
        if (!trimmed) continue
        const group = clause.playerIds
        const leadingCause = findLeadingCauseSource(
          segments,
          clause.predicateSegIndex,
        )

        // Active transitive verb: `@#p2杀死了@#p1`, `@#p2复活了@#p1`, `@#p2投毒了@#p1`
        const nextAfterPred = segments[clause.predicateSegIndex + 1]
        if (nextAfterPred?.kind === 'player' && !DEATH_NEGATION_RE.test(trimmed)) {
          const { playerIds: targetIds, endIdx } = collectForwardPlayerGroup(
            segments,
            clause.predicateSegIndex + 1,
          )
          const trail = trailingClauseAfterTarget(segments, endIdx)
          if (
            (ACTIVE_KILL_VERB_RE.test(trimmed) ||
              ACTIVE_KILL_VERB_EN_RE.test(trimmed)) &&
            !DEATH_NEGATION_RE.test(trail)
          ) {
            for (const pid of targetIds) {
              recordLogDeathState(
                logActiveByKey,
                logLastEventByKey,
                pid,
                'dead',
                event.id,
              )
            }
            handledTargetSegIndices.add(clause.predicateSegIndex + 1)
            sawLifeTextChange = true
            continue
          }
          if (
            ACTIVE_REVIVE_VERB_RE.test(trimmed) ||
            ACTIVE_REVIVE_VERB_EN_RE.test(trimmed)
          ) {
            for (const pid of targetIds) {
              recordLogDeathState(
                logActiveByKey,
                logLastEventByKey,
                pid,
                'alive',
                event.id,
              )
            }
            handledTargetSegIndices.add(clause.predicateSegIndex + 1)
            sawLifeTextChange = true
            continue
          }
          if (
            (ACTIVE_POISON_VERB_RE.test(trimmed) ||
              ACTIVE_POISON_VERB_EN_RE.test(trimmed)) &&
            !STATUS_NEGATION_RE.test(trimmed)
          ) {
            const explicitCaster = group[0]
            for (const pid of targetIds) {
              const attr = resolveClauseSourceAttribution({
                event,
                targetPlayerId: pid,
                explicitSourcePlayerId: explicitCaster,
                eventPlayers,
                rolesById,
              })
              recordLogStatus(
                logActiveByKey,
                logLastEventByKey,
                pid,
                'poisoned',
                true,
                event.id,
                logSourcesByKey,
                attr,
              )
            }
            handledTargetSegIndices.add(clause.predicateSegIndex + 1)
            continue
          }
        }

        // Substitute death: `@#p1代替@#p2死亡(了)` or `@#p1 died instead of @#p2`
        const afterPlayer = segments[clause.predicateSegIndex + 1]
        const afterText = segments[clause.predicateSegIndex + 2]
        if (
          (trimmed === '代替' &&
            afterPlayer?.kind === 'player' &&
            afterText?.kind === 'text' &&
            afterText.value.replace(/^\s+/, '').startsWith('死亡')) ||
          (/^died\s+(?:instead\s+of|in\s+place\s+of)\s*$/i.test(trimmed) &&
            afterPlayer?.kind === 'player')
        ) {
          for (const pid of group) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'dead',
              event.id,
            )
          }
          sawLifeTextChange = true
          continue
        }

        const head = leadingClause(trimmed)

        // Fake-dead / Living-corpse dual states (checked before generic death patterns).
        if (FAKE_DEAD_CLEAR_RE.test(head)) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              FAKE_DEAD_STATUS_KEY,
              false,
              event.id,
            )
          }
          sawLifeTextChange = true
        } else if (
          !STATUS_NEGATION_RE.test(head) &&
          (FAKE_DEAD_ACTIVE_RE.test(head) || FAKE_DEAD_ACTIVE_RE.test(trimmed))
        ) {
          for (const pid of group) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'fake-dead',
              event.id,
            )
          }
          sawLifeTextChange = true
        } else if (LIVING_CORPSE_CLEAR_RE.test(head)) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              LIVING_CORPSE_STATUS_KEY,
              false,
              event.id,
            )
          }
          sawLifeTextChange = true
        } else if (
          !STATUS_NEGATION_RE.test(head) &&
          (LIVING_CORPSE_ACTIVE_RE.test(head) ||
            LIVING_CORPSE_ACTIVE_RE.test(trimmed))
        ) {
          for (const pid of group) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'living-corpse',
              event.id,
            )
          }
          sawLifeTextChange = true
        } else {
          // Death vs execution immunity vs revival (including cause-unwrapped variants).
          const executedNoDeath =
            /^被处决\s*[，,]?\s*但/.test(trimmed) ||
            /^(?:was\s+)?executed\b[^.!\n]*(?:but\s+did\s+not\s+die|did\s+not\s+die|survived)/i.test(
              trimmed,
            )
          if (!executedNoDeath && !DEATH_NEGATION_RE.test(head)) {
            if (
              /^(?:再次|又)?(?:(?:夜晚|夜间|白天|当晚|当日)?死亡了|死于处决了?|死于[^\s，,。！？!?]*|被(?:处决|杀死|杀害|击杀|刀杀|刀了|斩杀|带走|毒死|炸死)了?|自杀了?|(?:夜晚|夜间|白天|当晚|当日)?死亡(?:$|[\s：:(（]))/.test(
                head,
              ) ||
              /^(?:to\s+die\b|(?:again\s+)?(?:died|was\s+executed(?:\s+and\s+died)?|executed\s+and\s+died|(?:was\s+)?(?:killed|slayed|slain)(?:\s+by\b)?)(?:$|[\s.,;:(!?]))/i.test(
                head,
              )
            ) {
              for (const pid of group) {
                recordLogDeathState(
                  logActiveByKey,
                  logLastEventByKey,
                  pid,
                  'dead',
                  event.id,
                )
              }
              sawLifeTextChange = true
            } else if (
              /^(?:再次|又)?被?复活/.test(head) ||
              /^(?:to\s+be\s+(?:resurrected|revived)\b|(?:was\s+)?(?:resurrected|revived)(?:\s+again)?(?:$|[\s.,;:(!?]))/i.test(
                head,
              )
            ) {
              for (const pid of group) {
                recordLogDeathState(
                  logActiveByKey,
                  logLastEventByKey,
                  pid,
                  'alive',
                  event.id,
                )
              }
              sawLifeTextChange = true
            }
          }
        }

        // Poisoned / cured.
        if (
          head.startsWith('恢复健康') ||
          head.startsWith('不再中毒') ||
          head.startsWith('解除中毒') ||
          /^(?:recovered\s+from\s+poison|is\s+no\s+longer\s+poisoned|no\s+longer\s+poisoned|became\s+healthy)\b/i.test(
            head,
          )
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'poisoned',
              false,
              event.id,
              logSourcesByKey,
            )
          }
        } else if (
          /^(?:(?:开局|初始|默认|再次|仍|又)\s*)?中毒(?:了|$|[\s：:(（])/.test(head) ||
          (!STATUS_NEGATION_RE.test(head) &&
            /^(?:再次|又)?被(?:投毒|下毒|毒了|毒到)/.test(head)) ||
          /^(?:to\s+become\s+poisoned\b|(?:became|is|are|were|still|was|starts?|started)\s+poisoned(?:$|[\s.,;:(!?]))/i.test(
            head,
          )
        ) {
          for (const pid of group) {
            const attr = resolveClauseSourceAttribution({
              event,
              targetPlayerId: pid,
              causePlayerId: clause.causePlayerId,
              priorCausativePlayerId,
              leadingCause,
              eventPlayers,
              rolesById,
            })
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'poisoned',
              true,
              event.id,
              logSourcesByKey,
              attr,
            )
          }
        }

        // Drunk / sobered up.
        if (
          head.startsWith('恢复清醒') ||
          head.startsWith('不再醉酒') ||
          head.startsWith('解除醉酒') ||
          head.startsWith('酒醒') ||
          /^(?:sobered\s+up|is\s+no\s+longer\s+drunk|no\s+longer\s+drunk|recovered\s+from\s+drunk(?:enness)?)\b/i.test(
            head,
          )
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'drunk',
              false,
              event.id,
              logSourcesByKey,
            )
          }
        } else if (
          /^(?:(?:开局|初始|默认|再次|仍|又)\s*)?醉酒(?:了|$|[\s：:(（])/.test(head) ||
          (!STATUS_NEGATION_RE.test(head) &&
            /^(?:(?:为|是)?开局醉酒|(?:再次|又)?被(?:灌醉|弄醉))/.test(head)) ||
          /^(?:to\s+become\s+drunk\b|(?:became|is|are|were|still|was|starts?|started)\s+drunk(?:$|[\s.,;:(!?]))/i.test(
            head,
          )
        ) {
          for (const pid of group) {
            const attr = resolveClauseSourceAttribution({
              event,
              targetPlayerId: pid,
              causePlayerId: clause.causePlayerId,
              priorCausativePlayerId,
              leadingCause,
              eventPlayers,
              rolesById,
            })
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'drunk',
              true,
              event.id,
              logSourcesByKey,
              attr,
            )
          }
        }

        // Madness / recovered.
        if (
          head.startsWith('恢复正常') ||
          head.startsWith('不再疯狂') ||
          head.startsWith('解除疯狂') ||
          /^(?:is\s+no\s+longer\s+mad|no\s+longer\s+mad|recovered\s+from\s+madness)\b/i.test(
            head,
          )
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'mad',
              false,
              event.id,
              logSourcesByKey,
            )
          }
        } else if (
          /^(?:(?:开局|初始|默认|再次|仍|又)\s*)?(?:陷入|处于)?疯狂(?:了|$|[\s：:(（])/.test(head) ||
          (!STATUS_NEGATION_RE.test(head) &&
            /^(?:再次|又)?被致疯/.test(head)) ||
          /^(?:to\s+become\s+mad\b|(?:became|is|are|were|still|was|starts?|started)\s+mad(?:$|[\s.,;:(!?]))/i.test(
            head,
          )
        ) {
          for (const pid of group) {
            const attr = resolveClauseSourceAttribution({
              event,
              targetPlayerId: pid,
              causePlayerId: clause.causePlayerId,
              priorCausativePlayerId,
              leadingCause,
              eventPlayers,
              rolesById,
            })
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'mad',
              true,
              event.id,
              logSourcesByKey,
              attr,
            )
          }
        }

        // Explicit custom-status gain/removal phrases recorded in log text.
        const gainedLabel = extractMatchedCustomStatus(
          head.match(GAIN_CUSTOM_STATUS_RE),
        )
        if (gainedLabel) {
          orderedCustomLabels.push(gainedLabel)
          const key = customStatusKey(gainedLabel)
          for (const pid of group) {
            const attr = resolveClauseSourceAttribution({
              event,
              targetPlayerId: pid,
              causePlayerId: clause.causePlayerId,
              priorCausativePlayerId,
              leadingCause,
              eventPlayers,
              rolesById,
            })
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              key,
              true,
              event.id,
              logSourcesByKey,
              attr,
            )
          }
        } else {
          const releasedLabel = extractMatchedCustomStatus(
            head.match(RELEASE_CUSTOM_STATUS_RE),
          )
          if (releasedLabel) {
            orderedCustomLabels.push(releasedLabel)
            const key = customStatusKey(releasedLabel)
            for (const pid of group) {
              recordLogStatus(
                logActiveByKey,
                logLastEventByKey,
                pid,
                key,
                false,
                event.id,
                logSourcesByKey,
              )
            }
          }
        }

        // Own native ability lost (including Preacher) / restored.
        if (
          LOSE_OWN_ABILITY_TEST_RE.test(trimmed) ||
          isPreacherLoseOwnAbilityClause(trimmed, clause.nextSegIndex, segments)
        ) {
          for (const pid of group) {
            const attr = resolveClauseSourceAttribution({
              event,
              targetPlayerId: pid,
              causePlayerId: clause.causePlayerId,
              priorCausativePlayerId,
              leadingCause,
              eventPlayers,
              rolesById,
            })
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              NO_ABILITY_STATUS_KEY,
              true,
              event.id,
              logSourcesByKey,
              attr,
            )
          }
        } else if (RESTORE_OWN_ABILITY_TEST_RE.test(trimmed)) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              NO_ABILITY_STATUS_KEY,
              false,
              event.id,
              logSourcesByKey,
            )
          }
        }

        if (CAUSATIVE_PRIOR_CLAUSE_RE.test(trimmed) && group.length === 1) {
          priorCausativePlayerId = group[0]
        }
      }

      // Impersonal / Storyteller-led transitive verbs: `今日处决了@#p1。`, `说书人杀死了@#p1。`
      for (let segIdx = 0; segIdx < segments.length - 1; segIdx += 1) {
        if (handledTargetSegIndices.has(segIdx + 1)) continue
        const beforeSeg = segments[segIdx]
        const targetSeg = segments[segIdx + 1]
        if (beforeSeg?.kind !== 'text' || targetSeg?.kind !== 'player') continue
        // Skip if this text segment directly follows another player (already handled as clause verb)
        if (segIdx > 0 && segments[segIdx - 1]?.kind === 'player') continue
        const beforeVal = beforeSeg.value
        if (beforeVal.includes('【声称】') || beforeVal.includes('[Claimed]')) continue
        if (DEATH_NEGATION_RE.test(beforeVal)) continue
        const { playerIds: targetIds, endIdx } = collectForwardPlayerGroup(
          segments,
          segIdx + 1,
        )
        const trail = trailingClauseAfterTarget(segments, endIdx)
        if (IMPERSONAL_KILL_BEFORE_RE.test(beforeVal) && !DEATH_NEGATION_RE.test(trail)) {
          for (const pid of targetIds) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'dead',
              event.id,
            )
          }
          sawLifeTextChange = true
        } else if (IMPERSONAL_REVIVE_BEFORE_RE.test(beforeVal)) {
          for (const pid of targetIds) {
            recordLogDeathState(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'alive',
              event.id,
            )
          }
          sawLifeTextChange = true
        }
      }

      // Role changes automatically clear native ability-loss (`失能`).
      const timelineChanges = extractPlayerStateChanges(plainText, {
        roles: match.script.roles,
        players: eventPlayers,
        fallbackActorPlayerId: event.actorPlayerIds?.[0],
      })
      for (const ch of timelineChanges) {
        if (ch.roleId !== undefined) {
          recordLogStatus(
            logActiveByKey,
            logLastEventByKey,
            ch.playerId,
            NO_ABILITY_STATUS_KEY,
            false,
            event.id,
            logSourcesByKey,
          )
        }
      }
    }

    if (
      !sawLifeTextChange &&
      (event.typeId === 'death' ||
        event.typeId === 'execute' ||
        event.typeId === 'execution')
    ) {
      for (const pid of event.targetPlayerIds ?? event.actorPlayerIds ?? []) {
        recordLogDeathState(
          logActiveByKey,
          logLastEventByKey,
          pid,
          'dead',
          event.id,
        )
      }
    }
  }

  const byPlayerId = buildPlayerStatusSnapshot(
    match,
    logActiveByKey,
    logLastEventByKey,
    logSourcesByKey,
    overrides,
    timeline.latestPlayers,
    rolesById,
  )

  // Collect every custom status label seen in chronological event order
  // (from statusApply + log text parsing), plus any custom:* keys in logActiveByKey
  // and manual overrides, so every custom status gets a consistent unique color.
  for (const activeMap of logActiveByKey.values()) {
    for (const key of activeMap.keys()) {
      const label = parseCustomStatusKey(key)
      if (label) orderedCustomLabels.push(label)
    }
  }
  for (const playerOverrides of Object.values(overrides)) {
    for (const key of Object.keys(playerOverrides)) {
      const label = parseCustomStatusKey(key)
      if (label) orderedCustomLabels.push(label)
    }
  }
  const customStatusColors = buildCustomStatusColorMap(orderedCustomLabels)

  return {
    byPlayerId,
    statusBeforeEvent,
    customStatusColors,
    logLastEventByKey,
    logActiveByKey,
  }
}

function setManualEntry(
  overrides: ManualPlayerStatusOverrides,
  playerId: string,
  statusKey: string,
  nextActive: boolean,
  logActive: boolean,
  logLastEventId: string | undefined,
  source?: ManualStatusSourceInput,
): ManualPlayerStatusOverrides {
  const nextAll: ManualPlayerStatusOverrides = { ...overrides }
  const nextPlayer = { ...(nextAll[playerId] ?? {}) }
  const hasExplicitSource = Boolean(
    nextActive &&
      (source?.sourcePlayerId?.trim() ||
        source?.sourceRoleId?.trim() ||
        source?.sourceRoleName?.trim()),
  )

  if (nextActive === logActive && !hasExplicitSource) {
    delete nextPlayer[statusKey]
  } else {
    const entry: ManualStatusOverrideEntry = { active: nextActive }
    if (logLastEventId) entry.overridesLogEventId = logLastEventId
    if (nextActive && source) {
      if (source.sourcePlayerId?.trim()) {
        entry.sourcePlayerId = source.sourcePlayerId.trim()
      }
      if (source.sourceRoleId?.trim()) {
        entry.sourceRoleId = source.sourceRoleId.trim()
      }
      if (source.sourceRoleName?.trim()) {
        entry.sourceRoleName = source.sourceRoleName.trim()
      }
    }
    nextPlayer[statusKey] = entry
  }

  if (Object.keys(nextPlayer).length === 0) {
    delete nextAll[playerId]
  } else {
    nextAll[playerId] = nextPlayer
  }
  return nextAll
}

function currentEffectiveActive(
  syncResult: PlayerStatusSyncResult,
  playerId: string,
  statusKey: string,
): boolean {
  const status = syncResult.byPlayerId.get(playerId)
  if (!status) return false
  if (statusKey === DEAD_STATUS_KEY) return status.dead
  if (statusKey === FAKE_DEAD_STATUS_KEY) return Boolean(status.fakeDead)
  if (statusKey === LIVING_CORPSE_STATUS_KEY) return Boolean(status.livingCorpse)
  if (statusKey === 'poisoned' || statusKey === 'drunk' || statusKey === 'mad') {
    return status.conditions.includes(statusKey)
  }
  const label = parseCustomStatusKey(statusKey)
  return label ? status.customStatuses.includes(label) : false
}

function isDeathStateKey(key: string): boolean {
  return (
    key === DEAD_STATUS_KEY ||
    key === FAKE_DEAD_STATUS_KEY ||
    key === LIVING_CORPSE_STATUS_KEY
  )
}

/** Set a player's manual death state (`alive` / `dead` / `fake-dead` / `living-corpse`), enforcing mutual exclusivity. */
export function setPlayerDeathStateOverride(
  match: Match,
  syncResult: PlayerStatusSyncResult,
  playerId: string,
  nextState: PlayerDeathState,
): ManualPlayerStatusOverrides {
  let overrides = readManualPlayerStatusOverrides(match)
  for (const key of DEATH_STATE_KEYS) {
    const logActive = syncResult.logActiveByKey.get(playerId)?.get(key) ?? false
    const logLastEventId = syncResult.logLastEventByKey
      .get(playerId)
      ?.get(key)
    const targetActive =
      (key === DEAD_STATUS_KEY && nextState === 'dead') ||
      (key === FAKE_DEAD_STATUS_KEY && nextState === 'fake-dead') ||
      (key === LIVING_CORPSE_STATUS_KEY && nextState === 'living-corpse')
    overrides = setManualEntry(
      overrides,
      playerId,
      key,
      targetActive,
      logActive,
      logLastEventId,
    )
  }
  return overrides
}

/** Toggle a builtin status (`dead`, `fake-dead`, `living-corpse`, `poisoned`, `drunk`, `mad`) or `custom:<label>`. */
export function togglePlayerStatusOverride(
  match: Match,
  syncResult: PlayerStatusSyncResult,
  playerId: string,
  statusKey: string,
  source?: ManualStatusSourceInput,
): ManualPlayerStatusOverrides {
  const current = currentEffectiveActive(syncResult, playerId, statusKey)
  if (isDeathStateKey(statusKey)) {
    const nextState: PlayerDeathState = current
      ? 'alive'
      : statusKey === FAKE_DEAD_STATUS_KEY
        ? 'fake-dead'
        : statusKey === LIVING_CORPSE_STATUS_KEY
          ? 'living-corpse'
          : 'dead'
    return setPlayerDeathStateOverride(match, syncResult, playerId, nextState)
  }
  const overrides = readManualPlayerStatusOverrides(match)
  const logActive = syncResult.logActiveByKey.get(playerId)?.get(statusKey) ?? false
  const logLastEventId = syncResult.logLastEventByKey
    .get(playerId)
    ?.get(statusKey)
  return setManualEntry(
    overrides,
    playerId,
    statusKey,
    !current,
    logActive,
    logLastEventId,
    source,
  )
}

/** Activate a custom status tag on `playerId`. */
export function addPlayerCustomStatusOverride(
  match: Match,
  syncResult: PlayerStatusSyncResult,
  playerId: string,
  rawLabel: string,
  source?: ManualStatusSourceInput,
): ManualPlayerStatusOverrides {
  const label = rawLabel.trim()
  const overrides = readManualPlayerStatusOverrides(match)
  if (!label) return overrides
  const key = customStatusKey(label)
  const logActive = syncResult.logActiveByKey.get(playerId)?.get(key) ?? false
  const logLastEventId = syncResult.logLastEventByKey.get(playerId)?.get(key)
  return setManualEntry(
    overrides,
    playerId,
    key,
    true,
    logActive,
    logLastEventId,
    source,
  )
}

/** Suppress or remove any status (`dead`, `poisoned`, `drunk`, `mad`, `custom:<label>`). */
export function removePlayerStatusOverride(
  match: Match,
  syncResult: PlayerStatusSyncResult,
  playerId: string,
  statusKey: string,
): ManualPlayerStatusOverrides {
  const overrides = readManualPlayerStatusOverrides(match)
  const logActive = syncResult.logActiveByKey.get(playerId)?.get(statusKey) ?? false
  const logLastEventId = syncResult.logLastEventByKey
    .get(playerId)
    ?.get(statusKey)
  return setManualEntry(
    overrides,
    playerId,
    statusKey,
    false,
    logActive,
    logLastEventId,
  )
}

/** Read a manual once-per-game exhaustion override (`undefined` if auto-synced). */
export function readOnceAbilityOverride(
  match: Match,
  playerId: string,
  abilityKey: string,
): boolean | undefined {
  const overrides = readManualPlayerStatusOverrides(match)
  const entry = overrides[playerId]?.[onceUsedStatusKey(abilityKey)]
  return entry ? entry.active : undefined
}

/** Toggle manual once-per-game exhaustion state for a player's ability slot (`main` or `gained:<roleId>`). */
export function toggleOnceAbilityOverride(
  match: Match,
  playerId: string,
  abilityKey: string,
  currentExhausted: boolean,
  autoExhausted: boolean,
): ManualPlayerStatusOverrides {
  const overrides = readManualPlayerStatusOverrides(match)
  const key = onceUsedStatusKey(abilityKey)
  const nextActive = !currentExhausted
  return setManualEntry(
    overrides,
    playerId,
    key,
    nextActive,
    autoExhausted,
    undefined,
  )
}

/** Clear all manual status overrides for `playerId` so pure log state takes over. */
export function resetPlayerStatusOverrides(
  match: Match,
  playerId: string,
): ManualPlayerStatusOverrides {
  const overrides = readManualPlayerStatusOverrides(match)
  if (!overrides[playerId]) return overrides
  const nextAll = { ...overrides }
  delete nextAll[playerId]
  return nextAll
}

export const GLOBAL_STATUS_OVERRIDE_KEY = '__global__'
export const FANG_GU_JUMP_USED_KEY = 'fanggu-jump-used'

/** Read manual global Fang Gu conversion override (`undefined` if auto-derived). */
export function readGlobalFangGuJumpOverride(match: Match): boolean | undefined {
  const overrides = readManualPlayerStatusOverrides(match)
  const entry = overrides[GLOBAL_STATUS_OVERRIDE_KEY]?.[FANG_GU_JUMP_USED_KEY]
  return entry ? entry.active : undefined
}

/** Toggle the global once-per-game Fang Gu Outsider conversion flag. */
export function toggleGlobalFangGuJumpOverride(
  match: Match,
  currentUsed: boolean,
  autoUsed: boolean,
): ManualPlayerStatusOverrides {
  const overrides = readManualPlayerStatusOverrides(match)
  return setManualEntry(
    overrides,
    GLOBAL_STATUS_OVERRIDE_KEY,
    FANG_GU_JUMP_USED_KEY,
    !currentUsed,
    autoUsed,
    undefined,
  )
}

const INTRINSIC_EXEMPT_SOURCE_ROLES = new Set([
  'drunk',
  'lunatic',
  'marionette',
])

const DEAD_EXEMPT_SOURCE_ROLES = new Set([
  'sweetheart',
  'vigormortis',
  'puzzlemaster',
  'plaguedoctor',
  'xizi',
  'xizigai',
  'jiubao',
  'heretic',
])

function normalizeOptionalRoleId(roleId: string | undefined): string {
  return roleId ? cleanRoleId(roleId) : ''
}

function isSourceRoleDeadExempt(roleId: string | undefined): boolean {
  const clean = normalizeOptionalRoleId(roleId)
  if (!clean) return false
  if (DEAD_EXEMPT_SOURCE_ROLES.has(clean)) return true
  const curated = lookupCuratedRoleSpec(clean)
  return Boolean(curated?.mechanics.worksWhileDead)
}

function resolveStatusDisplayLabel(
  statusKey: string,
  locale: AppLocale,
): string {
  if (
    statusKey === 'poisoned' ||
    statusKey === 'drunk' ||
    statusKey === 'mad'
  ) {
    return getBuiltinConditionLabel(statusKey, locale)
  }
  const customLabel = parseCustomStatusKey(statusKey)
  if (customLabel) {
    return localizeCustomStatusLabel(customLabel, locale)
  }
  return statusKey
}

/**
 * Compute gentle linked-status warnings when an active status's source player
 * is truly dead in the grimoire, changed role since applying the status, or
 * is currently interfered (poisoned / drunk / lost ability), with whitelisted
 * exemptions for works-while-dead and intrinsic status roles.
 */
export function computeLinkedStatusWarnings(
  match: Match,
  timeline: PlayerTimeline,
  statusSync: PlayerStatusSyncResult,
  locale?: AppLocale,
): LinkedStatusWarning[] {
  const lng = locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const rolesById = new Map(match.script.roles.map((r) => [r.id, r]))
  const latestById = new Map(timeline.latestPlayers.map((p) => [p.id, p]))
  const fallbackById = new Map(match.players.map((p) => [p.id, p]))
  const warnings: LinkedStatusWarning[] = []
  const seenWarningIds = new Set<string>()

  const getPlayer = (id: string) => latestById.get(id) ?? fallbackById.get(id)
  const getRoleName = (roleId: string | undefined, fallback?: string): string | undefined => {
    if (roleId) {
      const roleDef = rolesById.get(roleId)
      if (roleDef) return localizeRoleName(roleDef, lng)
    }
    return fallback ?? roleId
  }

  for (const player of match.players) {
    const targetStatus = statusSync.byPlayerId.get(player.id)
    if (!targetStatus?.statusSources) continue

    const targetLatest = getPlayer(player.id)
    const targetTrueRoleClean = normalizeOptionalRoleId(
      targetLatest?.cognitiveOverrideRoleId ?? targetLatest?.roleId,
    )
    const targetName = targetLatest?.name ?? player.name

    const activeStatusKeys: string[] = [
      ...targetStatus.conditions,
      ...targetStatus.customStatuses.map((label) => customStatusKey(label)),
    ]

    for (const statusKey of activeStatusKeys) {
      if (!isTrackedAttributionStatusKey(statusKey)) continue
      if (targetTrueRoleClean === 'drunk' && statusKey === 'drunk') continue
      if (
        targetTrueRoleClean === 'lunatic' &&
        (statusKey === 'drunk' || statusKey === 'mad')
      ) {
        continue
      }

      const attributions = targetStatus.statusSources[statusKey]
      if (!attributions || attributions.length === 0) continue

      const statusLabel = resolveStatusDisplayLabel(statusKey, lng)

      for (const attr of attributions) {
        const sourcePlayerId = attr.sourcePlayerId
        if (!sourcePlayerId) continue
        const sourcePlayer = getPlayer(sourcePlayerId)
        if (!sourcePlayer) continue

        const cleanSourceRole = normalizeOptionalRoleId(attr.sourceRoleId)
        if (cleanSourceRole && INTRINSIC_EXEMPT_SOURCE_ROLES.has(cleanSourceRole)) {
          continue
        }

        const sourceStatus = statusSync.byPlayerId.get(sourcePlayerId)
        const sourceName = sourcePlayer.name
        const sourceRoleName = getRoleName(attr.sourceRoleId, attr.sourceRoleName)
        const currentTrueRoleId =
          sourcePlayer.cognitiveOverrideRoleId ?? sourcePlayer.roleId
        const currentTrueRoleClean = normalizeOptionalRoleId(currentTrueRoleId)
        const currentSourceRoleName = getRoleName(currentTrueRoleId)

        let emittedDead = false

        // 1. Source truly dead in the real grimoire (exempting dead-persistent roles)
        if (
          isRealGrimoireDead(sourceStatus) &&
          !isSourceRoleDeadExempt(attr.sourceRoleId ?? currentTrueRoleId)
        ) {
          const id = `${player.id}::${statusKey}::${sourcePlayerId}::source-dead`
          if (!seenWarningIds.has(id)) {
            seenWarningIds.add(id)
            emittedDead = true
            const roleSuffix = sourceRoleName
              ? isEn
                ? ` (${sourceRoleName})`
                : `（${sourceRoleName}）`
              : ''
            warnings.push({
              id,
              targetPlayerId: player.id,
              targetPlayerName: targetName,
              statusKey,
              statusLabel,
              sourcePlayerId,
              sourcePlayerName: sourceName,
              ...(attr.sourceRoleId ? { sourceRoleId: attr.sourceRoleId } : {}),
              ...(sourceRoleName ? { sourceRoleName } : {}),
              reason: 'source-dead',
              message: isEn
                ? `Source ${sourceName}${roleSuffix} is dead in the grimoire; check whether ${targetName}'s "${statusLabel}" still applies.`
                : `来源 ${sourceName}${roleSuffix}已真实死亡，请确认 ${targetName} 的「${statusLabel}」是否仍生效。`,
              ...(attr.sourceEventId ? { sourceEventId: attr.sourceEventId } : {}),
              sourceKind: attr.sourceKind,
            })
          }
        }

        // 2. Source changed role since applying the status
        if (
          cleanSourceRole &&
          currentTrueRoleClean &&
          cleanSourceRole !== currentTrueRoleClean
        ) {
          const id = `${player.id}::${statusKey}::${sourcePlayerId}::source-role-changed`
          if (!seenWarningIds.has(id)) {
            seenWarningIds.add(id)
            const prevRoleLabel = sourceRoleName ?? attr.sourceRoleId ?? ''
            const nextRoleLabel = currentSourceRoleName ?? currentTrueRoleId ?? ''
            warnings.push({
              id,
              targetPlayerId: player.id,
              targetPlayerName: targetName,
              statusKey,
              statusLabel,
              sourcePlayerId,
              sourcePlayerName: sourceName,
              ...(attr.sourceRoleId ? { sourceRoleId: attr.sourceRoleId } : {}),
              ...(sourceRoleName ? { sourceRoleName } : {}),
              ...(currentTrueRoleId ? { currentSourceRoleId: currentTrueRoleId } : {}),
              ...(currentSourceRoleName ? { currentSourceRoleName } : {}),
              reason: 'source-role-changed',
              message: isEn
                ? `Source ${sourceName} changed role from ${prevRoleLabel} to ${nextRoleLabel}; check whether ${targetName}'s "${statusLabel}" still applies.`
                : `来源 ${sourceName} 已由「${prevRoleLabel}」变更为「${nextRoleLabel}」，请确认 ${targetName} 的「${statusLabel}」是否仍生效。`,
              ...(attr.sourceEventId ? { sourceEventId: attr.sourceEventId } : {}),
              sourceKind: attr.sourceKind,
            })
          }
        }

        // 3. Source currently interfered (poisoned / drunk / no-ability)
        if (!emittedDead) {
          const interferenceLabels: string[] = []
          const isSelf = sourcePlayerId === player.id
          if (
            sourceStatus?.conditions.includes('poisoned') &&
            !(isSelf && statusKey === 'poisoned')
          ) {
            interferenceLabels.push(getBuiltinConditionLabel('poisoned', lng))
          }
          if (
            sourceStatus?.conditions.includes('drunk') &&
            !(isSelf && statusKey === 'drunk')
          ) {
            interferenceLabels.push(getBuiltinConditionLabel('drunk', lng))
          }
          const hasNoAbility =
            sourceStatus?.customStatuses.includes(NO_ABILITY_STATUS_LABEL) ||
            Boolean((sourcePlayer as EffectivePlayer).lostOwnAbility)
          if (hasNoAbility && !(isSelf && statusKey === NO_ABILITY_STATUS_KEY)) {
            interferenceLabels.push(
              localizeCustomStatusLabel(NO_ABILITY_STATUS_LABEL, lng),
            )
          }

          if (interferenceLabels.length > 0) {
            const id = `${player.id}::${statusKey}::${sourcePlayerId}::source-interfered`
            if (!seenWarningIds.has(id)) {
              seenWarningIds.add(id)
              const roleSuffix = sourceRoleName
                ? isEn
                  ? ` (${sourceRoleName})`
                  : `（${sourceRoleName}）`
                : ''
              const joined = interferenceLabels.join(isEn ? ' / ' : '、')
              warnings.push({
                id,
                targetPlayerId: player.id,
                targetPlayerName: targetName,
                statusKey,
                statusLabel,
                sourcePlayerId,
                sourcePlayerName: sourceName,
                ...(attr.sourceRoleId ? { sourceRoleId: attr.sourceRoleId } : {}),
                ...(sourceRoleName ? { sourceRoleName } : {}),
                sourceInterferenceLabels: interferenceLabels,
                reason: 'source-interfered',
                message: isEn
                  ? `Source ${sourceName}${roleSuffix} is currently ${joined}; check whether ${targetName}'s "${statusLabel}" is affected.`
                  : `来源 ${sourceName}${roleSuffix}当前处于${joined}状态，请确认 ${targetName} 的「${statusLabel}」是否受影响。`,
                ...(attr.sourceEventId ? { sourceEventId: attr.sourceEventId } : {}),
                sourceKind: attr.sourceKind,
              })
            }
          }
        }
      }
    }
  }

  return warnings
}
