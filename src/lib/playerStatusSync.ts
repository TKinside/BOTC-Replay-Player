import {
  PLAYER_STATUS_OVERRIDES_META_KEY,
  type ManualPlayerStatusOverrides,
  type ManualStatusOverrideEntry,
  type Match,
} from '@/domain'
import {
  parseLogText,
  stripTextColorMarkup,
  type LogTextSegment,
} from './customTextCompose'
import {
  derivePlayerTimeline,
  type PlayerTimeline,
} from './playerTimeline'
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

export const DEAD_STATUS_KEY = 'dead'
export const CUSTOM_STATUS_PREFIX = 'custom:'

export function customStatusKey(label: string): string {
  return `${CUSTOM_STATUS_PREFIX}${label.trim()}`
}

export function parseCustomStatusKey(key: string): string | undefined {
  if (!key.startsWith(CUSTOM_STATUS_PREFIX)) return undefined
  const label = key.slice(CUSTOM_STATUS_PREFIX.length).trim()
  return label || undefined
}

export interface PlayerLiveStatus {
  dead: boolean
  conditions: BuiltinConditionId[]
  customStatuses: string[]
  /** True when at least one active or suppressed status comes from a manual override. */
  hasManualOverride: boolean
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
): string[] {
  if (!status) return []
  const labels: string[] = status.conditions.map(
    (id) => BUILTIN_CONDITION_LABELS[id],
  )
  for (const custom of status.customStatuses) {
    const trimmed = custom.trim()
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
): ColoredStatusTag[] {
  if (!status) return []
  const tags: ColoredStatusTag[] = status.conditions.map((id) => ({
    key: id,
    label: BUILTIN_CONDITION_LABELS[id],
    color: BUILTIN_STATUS_COLORS[id],
  }))
  const seenLabels = new Set(tags.map((t) => t.label))
  for (const custom of status.customStatuses) {
    const trimmed = custom.trim()
    if (!trimmed || seenLabels.has(trimmed)) continue
    seenLabels.add(trimmed)
    tags.push({
      key: customStatusKey(trimmed),
      label: trimmed,
      color: resolveCustomStatusColor(trimmed, customColorMap),
    })
  }
  return tags
}

/** Format active status anomalies as `[状态1 状态2]`, or empty string if none. */
export function formatPlayerStatusBracket(
  status?: PlayerLiveStatus,
): string {
  const labels = formatPlayerStatusLabels(status)
  return labels.length > 0 ? `[${labels.join(' ')}]` : ''
}

const SUMMARY_LINE_PREFIXES = [
  '昨晚',
  '昨天夜里',
  '当前场上',
  '尚未经历夜晚',
  '场上 ',
] as const

const PLAYER_LIST_CONNECTOR_RE = /^(?:[、和与及]|\s*和\s*|\s*与\s*)$/
const DEATH_NEGATION_RE = /(?:不会死亡|没有死亡|未死亡|免于死亡|未死)/
const RELEASE_CUSTOM_STATUS_RE = /^解除「([^」]+)」状态/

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
      cleanMap[key] = entry.overridesLogEventId
        ? {
            active: entry.active,
            overridesLogEventId: entry.overridesLogEventId,
          }
        : { active: entry.active }
    }
    if (Object.keys(cleanMap).length > 0) {
      out[playerId] = cleanMap
    }
  }
  return out
}

function collectLeadingPlayerGroup(
  segments: readonly LogTextSegment[],
  anchorIdx: number,
): string[] {
  const ids: string[] = []
  const anchor = segments[anchorIdx]
  if (anchor?.kind === 'player') {
    ids.unshift(anchor.player.id)
  }
  let idx = anchorIdx
  while (idx >= 2) {
    const conn = segments[idx - 1]
    const prevPlayer = segments[idx - 2]
    if (
      conn?.kind !== 'text' ||
      prevPlayer?.kind !== 'player' ||
      !PLAYER_LIST_CONNECTOR_RE.test(conn.value)
    ) {
      break
    }
    if (!ids.includes(prevPlayer.player.id)) {
      ids.unshift(prevPlayer.player.id)
    }
    idx -= 2
  }
  return ids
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

function recordLogStatus(
  activeByPlayer: Map<string, Map<string, boolean>>,
  lastEventByPlayer: Map<string, Map<string, string | undefined>>,
  playerId: string,
  statusKey: string,
  active: boolean,
  eventId: string,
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
}

function buildPlayerStatusSnapshot(
  match: Match,
  logActiveByKey: Map<string, Map<string, boolean>>,
  logLastEventByKey: Map<string, Map<string, string | undefined>>,
  overrides: ManualPlayerStatusOverrides,
): Map<string, PlayerLiveStatus> {
  const snapshot = new Map<string, PlayerLiveStatus>()

  for (const player of match.players) {
    const pid = player.id
    const activeMap = logActiveByKey.get(pid) ?? new Map<string, boolean>()
    const lastEventMap =
      logLastEventByKey.get(pid) ?? new Map<string, string | undefined>()
    const manualMap = overrides[pid] ?? {}

    const allKeys = new Set<string>([
      ...activeMap.keys(),
      ...Object.keys(manualMap),
    ])

    let dead = false
    const conditions: BuiltinConditionId[] = []
    const customStatuses: string[] = []
    let hasManualOverride = false

    const orderedKeys: string[] = [
      DEAD_STATUS_KEY,
      'poisoned',
      'drunk',
      'mad',
      ...[...allKeys].filter(
        (k) =>
          k !== DEAD_STATUS_KEY &&
          k !== 'poisoned' &&
          k !== 'drunk' &&
          k !== 'mad',
      ),
    ]

    for (const key of orderedKeys) {
      const logActive = activeMap.get(key) ?? false
      const logEventId = lastEventMap.get(key)
      const manual = manualMap[key]

      let effective = logActive
      if (manual && manual.overridesLogEventId === logEventId) {
        effective = manual.active
        if (manual.active !== logActive) {
          hasManualOverride = true
        }
      }

      if (!effective) continue
      if (key === DEAD_STATUS_KEY) {
        dead = true
      } else if (key === 'poisoned' || key === 'drunk' || key === 'mad') {
        conditions.push(key)
      } else {
        const customLabel = parseCustomStatusKey(key)
        if (customLabel) customStatuses.push(customLabel)
      }
    }

    snapshot.set(pid, {
      dead,
      conditions,
      customStatuses,
      hasManualOverride,
    })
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
  const logActiveByKey = new Map<string, Map<string, boolean>>()
  const logLastEventByKey = new Map<string, Map<string, string | undefined>>()

  for (const p of match.players) {
    logActiveByKey.set(p.id, new Map())
    logLastEventByKey.set(p.id, new Map())
  }

  const overrides = readManualPlayerStatusOverrides(match)
  const statusBeforeEvent = new Map<string, Map<string, PlayerLiveStatus>>()
  const orderedEvents = orderEventsByPhases(match)

  for (const event of orderedEvents) {
    statusBeforeEvent.set(
      event.id,
      buildPlayerStatusSnapshot(
        match,
        logActiveByKey,
        logLastEventByKey,
        overrides,
      ),
    )

    let sawLifeTextChange = false

    if (event.statusApply && event.statusApply.length > 0) {
      for (const patch of event.statusApply) {
        const isAdd = patch.op === 'add' || patch.op === 'replace'
        if (patch.statusId === 'alive') {
          if (isAdd) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              patch.playerId,
              DEAD_STATUS_KEY,
              false,
              event.id,
            )
            sawLifeTextChange = true
          }
          continue
        }
        if (patch.statusId === DEAD_STATUS_KEY) {
          recordLogStatus(
            logActiveByKey,
            logLastEventByKey,
            patch.playerId,
            DEAD_STATUS_KEY,
            isAdd,
            event.id,
          )
          sawLifeTextChange = true
          continue
        }
        if (
          patch.statusId === 'poisoned' ||
          patch.statusId === 'drunk' ||
          patch.statusId === 'mad'
        ) {
          recordLogStatus(
            logActiveByKey,
            logLastEventByKey,
            patch.playerId,
            patch.statusId,
            isAdd,
            event.id,
          )
          continue
        }
        const customLabel = parseCustomStatusKey(patch.statusId)
        if (customLabel) {
          recordLogStatus(
            logActiveByKey,
            logLastEventByKey,
            patch.playerId,
            customStatusKey(customLabel),
            isAdd,
            event.id,
          )
        }
      }
    }

    const plainText = event.text ? stripTextColorMarkup(event.text) : ''
    if (plainText && !isSummaryReportText(plainText)) {
      const eventPlayers =
        timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers
      const segments = parseLogText(plainText, {
        roles: match.script.roles,
        players: eventPlayers,
      })

      for (let i = 0; i < segments.length; i += 1) {
        const seg = segments[i]
        if (seg?.kind !== 'player') continue

        const next = segments[i + 1]
        if (next?.kind !== 'text') continue
        const trimmed = next.value.replace(/^\s+/, '')
        if (!trimmed) continue

        // Target-bearing death/revival templates (`@#p1因@#p2的能力而死亡`, `@#p1代替@#p2死亡`).
        const afterPlayer = segments[i + 2]
        const afterText = segments[i + 3]
        if (afterPlayer?.kind === 'player' && afterText?.kind === 'text') {
          const tail = afterText.value.replace(/^\s+/, '')
          if (trimmed === '因') {
            if (tail.startsWith('的能力而死亡')) {
              for (const pid of collectLeadingPlayerGroup(segments, i)) {
                recordLogStatus(
                  logActiveByKey,
                  logLastEventByKey,
                  pid,
                  DEAD_STATUS_KEY,
                  true,
                  event.id,
                )
              }
              sawLifeTextChange = true
              i += 2
              continue
            }
            if (tail.startsWith('的能力而复活')) {
              for (const pid of collectLeadingPlayerGroup(segments, i)) {
                recordLogStatus(
                  logActiveByKey,
                  logLastEventByKey,
                  pid,
                  DEAD_STATUS_KEY,
                  false,
                  event.id,
                )
              }
              sawLifeTextChange = true
              i += 2
              continue
            }
          }
          if (trimmed === '代替' && tail.startsWith('死亡')) {
            for (const pid of collectLeadingPlayerGroup(segments, i)) {
              recordLogStatus(
                logActiveByKey,
                logLastEventByKey,
                pid,
                DEAD_STATUS_KEY,
                true,
                event.id,
              )
            }
            sawLifeTextChange = true
            i += 2
            continue
          }
        }

        const head = leadingClause(trimmed)
        const group = collectLeadingPlayerGroup(segments, i)

        // Death vs execution immunity vs revival.
        const executedNoDeath = /^被处决\s*[，,]?\s*但/.test(trimmed)
        if (!executedNoDeath && !DEATH_NEGATION_RE.test(head)) {
          if (
            /^(?:再次|又)?(?:死亡了|死于处决|被处决|死亡(?:$|[\s：:(（]))/.test(
              head,
            )
          ) {
            for (const pid of group) {
              recordLogStatus(
                logActiveByKey,
                logLastEventByKey,
                pid,
                DEAD_STATUS_KEY,
                true,
                event.id,
              )
            }
            sawLifeTextChange = true
          } else if (/^(?:再次|又)?复活/.test(head)) {
            for (const pid of group) {
              recordLogStatus(
                logActiveByKey,
                logLastEventByKey,
                pid,
                DEAD_STATUS_KEY,
                false,
                event.id,
              )
            }
            sawLifeTextChange = true
          }
        }

        // Poisoned / cured.
        if (
          head.startsWith('恢复健康') ||
          head.startsWith('不再中毒') ||
          head.startsWith('解除中毒')
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'poisoned',
              false,
              event.id,
            )
          }
        } else if (/^(?:再次|仍|又)?中毒(?:了|$|[\s：:(（])/.test(head)) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'poisoned',
              true,
              event.id,
            )
          }
        }

        // Drunk / sobered up.
        if (
          head.startsWith('恢复清醒') ||
          head.startsWith('不再醉酒') ||
          head.startsWith('解除醉酒') ||
          head.startsWith('酒醒')
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'drunk',
              false,
              event.id,
            )
          }
        } else if (/^(?:再次|仍|又)?醉酒(?:了|$|[\s：:(（])/.test(head)) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'drunk',
              true,
              event.id,
            )
          }
        }

        // Madness / recovered.
        if (
          head.startsWith('恢复正常') ||
          head.startsWith('不再疯狂') ||
          head.startsWith('解除疯狂')
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'mad',
              false,
              event.id,
            )
          }
        } else if (
          /^(?:再次|仍|又)?(?:陷入|处于)?疯狂(?:了|$|[\s：:(（])/.test(head)
        ) {
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              'mad',
              true,
              event.id,
            )
          }
        }

        // Explicit custom-status removal phrase recorded by EventLogPanel.
        const releaseMatch = head.match(RELEASE_CUSTOM_STATUS_RE)
        if (releaseMatch?.[1]) {
          const key = customStatusKey(releaseMatch[1])
          for (const pid of group) {
            recordLogStatus(
              logActiveByKey,
              logLastEventByKey,
              pid,
              key,
              false,
              event.id,
            )
          }
        }
      }
    }

    if (
      !sawLifeTextChange &&
      (event.typeId === 'death' || event.typeId === 'execute')
    ) {
      for (const pid of event.targetPlayerIds ?? event.actorPlayerIds ?? []) {
        recordLogStatus(
          logActiveByKey,
          logLastEventByKey,
          pid,
          DEAD_STATUS_KEY,
          true,
          event.id,
        )
      }
    }
  }

  const byPlayerId = buildPlayerStatusSnapshot(
    match,
    logActiveByKey,
    logLastEventByKey,
    overrides,
  )

  // Collect every custom status label seen in chronological event order + manual overrides
  // so each distinct custom status gets its own unique, consistent color across the match.
  const orderedCustomLabels: string[] = []
  for (const event of orderedEvents) {
    if (event.statusApply) {
      for (const patch of event.statusApply) {
        const label = parseCustomStatusKey(patch.statusId)
        if (label) orderedCustomLabels.push(label)
      }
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
): ManualPlayerStatusOverrides {
  const nextAll: ManualPlayerStatusOverrides = { ...overrides }
  const nextPlayer = { ...(nextAll[playerId] ?? {}) }

  if (nextActive === logActive) {
    delete nextPlayer[statusKey]
  } else {
    nextPlayer[statusKey] = logLastEventId
      ? { active: nextActive, overridesLogEventId: logLastEventId }
      : { active: nextActive }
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
  if (statusKey === 'poisoned' || statusKey === 'drunk' || statusKey === 'mad') {
    return status.conditions.includes(statusKey)
  }
  const label = parseCustomStatusKey(statusKey)
  return label ? status.customStatuses.includes(label) : false
}

/** Toggle a builtin status (`dead`, `poisoned`, `drunk`, `mad`) or `custom:<label>`. */
export function togglePlayerStatusOverride(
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
  const current = currentEffectiveActive(syncResult, playerId, statusKey)
  return setManualEntry(
    overrides,
    playerId,
    statusKey,
    !current,
    logActive,
    logLastEventId,
  )
}

/** Activate a custom status tag on `playerId`. */
export function addPlayerCustomStatusOverride(
  match: Match,
  syncResult: PlayerStatusSyncResult,
  playerId: string,
  rawLabel: string,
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
