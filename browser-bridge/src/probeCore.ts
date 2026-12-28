export interface BridgeReminderToken {
  role: string
  name: string
}

export interface GrimoireBridgeEventBase {
  seq: number
  sessionNonce: string
  occurredAt: string
}

export interface GrimoireBridgeSnapshotEvent extends GrimoireBridgeEventBase {
  kind: 'snapshot'
  grimoireJson: string
  isNight: boolean
  roomLabel?: string
}

export interface GrimoireBridgePhaseToggleEvent extends GrimoireBridgeEventBase {
  kind: 'phase_toggle'
  isNight: boolean
}

export interface GrimoireBridgeVoteRecordedEvent extends GrimoireBridgeEventBase {
  kind: 'vote_recorded'
  timestamp?: string
  nominator: string
  nominee: string
  type: '处决' | '流放'
  mode: '睁眼' | '闭眼'
  votes: number
  majority: number
  votedPlayers: string[]
}

export interface GrimoireBridgeExecutionMarkedEvent extends GrimoireBridgeEventBase {
  kind: 'execution_marked'
  seatIndex: number
  playerName?: string
}

export interface GrimoireBridgeSeatStateDiffEvent extends GrimoireBridgeEventBase {
  kind: 'seat_state_diff'
  seatIndex: number
  playerName: string
  roleId?: string
  prevRoleId?: string
  isDead?: boolean
  prevIsDead?: boolean
  addedReminders?: BridgeReminderToken[]
  removedReminders?: BridgeReminderToken[]
}

export interface GrimoireBridgeStChatMessageEvent extends GrimoireBridgeEventBase {
  kind: 'st_chat_message'
  playerId: string
  seatIndex?: number
  playerName: string
  direction: 'player_to_st' | 'st_to_player'
  senderName: string
  text: string
  origin?: 'native' | 'guided_console'
  requestId?: string
}

export interface BridgeRosterSeat {
  seatIndex: number
  grimoirePlayerId: string
  playerName: string
  roleId: string
  isDead: boolean
  isSeated: boolean
}

export type BridgeRosterChangeReason =
  | 'seat_swap'
  | 'seat_move'
  | 'seat_added'
  | 'seat_removed'
  | 'seat_cleared'
  | 'occupancy_or_name'
  | 'bluffs_changed'
  | 'bulk_set'

export interface GrimoireBridgeRosterSyncEvent extends GrimoireBridgeEventBase {
  kind: 'roster_sync'
  reason: BridgeRosterChangeReason
  seats: BridgeRosterSeat[]
  swapIndices?: [number, number]
  moveFrom?: number
  moveTo?: number
  relocatedPlayer?: {
    grimoirePlayerId: string
    playerName: string
    fromSeatIndex: number
    toSeatIndex: number
  }
  bluffs?: string[]
}

export type GrimoireBridgeEvent =
  | GrimoireBridgeSnapshotEvent
  | GrimoireBridgePhaseToggleEvent
  | GrimoireBridgeVoteRecordedEvent
  | GrimoireBridgeExecutionMarkedEvent
  | GrimoireBridgeSeatStateDiffEvent
  | GrimoireBridgeStChatMessageEvent
  | GrimoireBridgeRosterSyncEvent

export interface TownsquareRoleRef {
  id?: string
  name?: string
  [key: string]: unknown
}

export interface TownsquareReminder {
  role?: string
  name?: string
  [key: string]: unknown
}

export interface TownsquarePlayer {
  id?: string
  name?: string
  role?: TownsquareRoleRef | string | null
  isDead?: boolean
  reminders?: TownsquareReminder[]
  stReminders?: TownsquareReminder[]
  chatGroup?: string
  isWraith?: boolean
  isUsingWraith?: boolean
  isAllowRole?: boolean
  [key: string]: unknown
}

export interface TownsquareEdition {
  id?: string
  name?: string
  isOfficial?: boolean
  [key: string]: unknown
}

export interface TownsquareFabled {
  id?: string
  isCustom?: boolean
  [key: string]: unknown
}

export interface TownsquareVoteRecord {
  timestamp?: unknown
  nominator?: unknown
  nominee?: unknown
  type?: unknown
  mode?: unknown
  votes?: unknown
  majority?: unknown
  votedPlayers?: unknown
  [key: string]: unknown
}

export interface TownsquareChatHistoryEntry {
  id?: string
  chat?: string[]
  [key: string]: unknown
}

export interface TownsquareState {
  grimoire?: {
    isNight?: boolean
    [key: string]: unknown
  }
  edition?: TownsquareEdition
  roles?: Map<string, unknown> | unknown[] | Record<string, unknown>
  players?: {
    players?: TownsquarePlayer[]
    bluffs?: Array<TownsquareRoleRef | null | undefined>
    fabled?: Array<TownsquareFabled | null | undefined>
    [key: string]: unknown
  }
  session?: {
    isSpectator?: boolean
    sessionId?: string
    playerId?: string
    playerName?: string
    markedPlayer?: number
    voteHistory?: TownsquareVoteRecord[]
    chatHistory?: TownsquareChatHistoryEntry[]
    [key: string]: unknown
  }
  [key: string]: unknown
}

export interface TownsquareMutation {
  type: string
  payload?: unknown
}

export interface TownsquareStore {
  state: TownsquareState
  getters?: Record<string, unknown>
  commit?: (type: string, payload?: unknown) => void
  subscribe: (
    fn: (mutation: TownsquareMutation, state: TownsquareState) => void,
  ) => () => void
}

export interface SendTownsquareChatTarget {
  requestId?: string
  playerId?: string
  seatIndex?: number
  playerName?: string
  text: string
}

export interface GuidedSentRecord {
  receivingPlayerId: string
  message: string
  requestId?: string
}

export type SendTownsquareChatResult =
  | {
      ok: true
      playerId: string
      seatIndex: number
      playerName: string
      formattedMessage: string
      wraithNotifiedCount: number
    }
  | {
      ok: false
      error: string
    }

export interface SerializedTownsquareSnapshot {
  bluffs: string[]
  edition: Record<string, unknown>
  roles: unknown
  fabled: Array<Record<string, unknown>>
  players: Array<Record<string, unknown>>
}

export interface SeatSnapshotCacheEntry {
  seatIndex: number
  playerId: string
  playerName: string
  roleId: string
  isDead: boolean
  reminders: BridgeReminderToken[]
}

export interface SeatStateDiffPayload {
  kind: 'seat_state_diff'
  seatIndex: number
  playerName: string
  roleId?: string
  prevRoleId?: string
  isDead?: boolean
  prevIsDead?: boolean
  addedReminders?: BridgeReminderToken[]
  removedReminders?: BridgeReminderToken[]
}

export interface TownsquareStatusSnapshot {
  grimoireReady: boolean
  isSpectator: boolean
  playerCount: number
  isNight: boolean
  sessionId: string
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface TownsquareObserverOptions {
  store: TownsquareStore
  onEvent: (event: GrimoireBridgeEvent) => void
  onStatusChange?: (status: TownsquareStatusSnapshot) => void
  storage?: StorageLike | null
  storageKey?: string
  now?: () => number
  createNonce?: () => string
  chatSentTtlMs?: number
}

export interface TownsquareObserver {
  emitSnapshot(roomLabel?: string): GrimoireBridgeSnapshotEvent | null
  sendChat(target: SendTownsquareChatTarget): SendTownsquareChatResult
  getStatus(): TownsquareStatusSnapshot
  getLastSeq(): number
  getSessionNonce(): string
  stop(): void
}

export interface PendingEventBuffer {
  enqueue(event: GrimoireBridgeEvent): void
  peek(limit?: number): GrimoireBridgeEvent[]
  ackUpTo(seq: number, sessionNonce?: string): void
  size(): number
  clear(): void
}

export const COLLECTOR_STORAGE_KEY = 'botc-live-bridge-collector-v1'
export const RECENT_ST_SENT_TTL_MS = 15_000
export const RECENT_LEFT_PLAYER_TTL_MS = 15_000

const WRAITH_MIRROR_RE = /^\s*\[亡魂\]\[/u
const SYSTEM_GROUP_NOTICE_RE = /^\s*\[(?:你已加入群聊|群聊中有|.*加入群聊|.*离开群聊)/u
const MAX_CHAT_MESSAGE_LEN = 245

const SEAT_MUTATION_TYPES = new Set([
  'players/update',
  'players/set',
])
const ROSTER_STRUCTURAL_MUTATION_MAP: Readonly<
  Record<string, Extract<BridgeRosterChangeReason, 'seat_added' | 'seat_removed' | 'seat_cleared'>>
> = {
  'players/add': 'seat_added',
  'players/remove': 'seat_removed',
  'players/clear': 'seat_cleared',
}
const ALL_SEAT_CACHE_MUTATION_TYPES = new Set([
  'players/update',
  'players/set',
  'players/swap',
  'players/move',
  'players/add',
  'players/remove',
  'players/clear',
])

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

function readRoleId(role: TownsquarePlayer['role']): string {
  if (typeof role === 'string') return role.trim()
  if (isPlainRecord(role) && typeof role.id === 'string') {
    return role.id.trim()
  }
  return ''
}

function defaultCreateNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `grim-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  }
  return `grim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage
    }
  } catch {
    // Storage access may be restricted
  }
  return null
}

function reminderMultisetKey(token: BridgeReminderToken): string {
  return `${token.role.trim().toLowerCase()}\u0000${token.name.trim().toLowerCase()}`
}

/** Return true when a Townsquare chat line is a Wraith mirror echo (`[亡魂][...`). */
export function isWraithMirrorLine(raw: string): boolean {
  return typeof raw === 'string' && WRAITH_MIRROR_RE.test(raw)
}

/** Return true when a Townsquare chat line is a system group-chat notice. */
export function isSystemGroupNoticeLine(raw: string): boolean {
  return typeof raw === 'string' && SYSTEM_GROUP_NOTICE_RE.test(raw)
}

/** Split Townsquare `"<sender>: <text>"` (or full-width colon) cleanly. */
export function parseTownsquareChatLine(raw: string): {
  senderName: string
  text: string
} {
  if (typeof raw !== 'string') {
    return { senderName: '', text: '' }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { senderName: '', text: '' }
  }

  // Prefer ASCII ": " separator first (standard Townsquare chat format),
  // then fall back to first ASCII ":" or full-width "：" within sender length bounds.
  const colonSpaceIdx = trimmed.indexOf(': ')
  if (colonSpaceIdx > 0 && colonSpaceIdx <= 64) {
    return {
      senderName: trimmed.slice(0, colonSpaceIdx).trim(),
      text: trimmed.slice(colonSpaceIdx + 2).trim(),
    }
  }

  const genericMatch = /^([^:：\r\n]{1,64})[:：]\s*([\s\S]*)$/.exec(trimmed)
  if (genericMatch) {
    return {
      senderName: genericMatch[1]!.trim(),
      text: genericMatch[2]!.trim(),
    }
  }

  return { senderName: '', text: trimmed }
}

/** Normalize and merge `reminders` + `stReminders` into `{ role, name }[]`. */
export function normalizeReminderTokens(
  reminders?: unknown,
  stReminders?: unknown,
): BridgeReminderToken[] {
  const out: BridgeReminderToken[] = []
  const appendList = (list: unknown) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (!isPlainRecord(item)) continue
      const role = typeof item.role === 'string' ? item.role.trim() : ''
      const name = typeof item.name === 'string' ? item.name.trim() : ''
      if (!role && !name) continue
      out.push({ role, name })
    }
  }
  appendList(reminders)
  appendList(stReminders)
  return out
}

const OFFICIAL_EDITION_IDS = new Set([
  'tb',
  'bmr',
  'snv',
  'luf',
  'ngj',
  'troublebrewing',
  'badmoonrising',
  'sectsandviolets',
  'laissezunfaire',
  'nogreaterjoy',
])

function normalizeRoleLookupKey(rawId: string): string {
  return rawId.trim().toLowerCase()
}

function cloneSerializableRoleObject(
  obj: Record<string, unknown>,
  fallbackId?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'function' || typeof v === 'symbol' || v === undefined) {
      continue
    }
    out[k] = v
  }
  const hasId = typeof out.id === 'string' && out.id.trim().length > 0
  const hasCompressedId =
    typeof out['0'] === 'string' && out['0'].trim().length > 0
  if (!hasId && !hasCompressedId && fallbackId && fallbackId.trim()) {
    out.id = fallbackId.trim()
  }
  return out
}

function readRoleEntryId(entry: unknown, fallbackKey?: string): string {
  if (typeof entry === 'string') return entry.trim()
  if (isPlainRecord(entry)) {
    if (typeof entry.id === 'string' && entry.id.trim()) return entry.id.trim()
    if (typeof entry['0'] === 'string' && entry['0'].trim()) {
      return entry['0'].trim()
    }
  }
  return typeof fallbackKey === 'string' ? fallbackKey.trim() : ''
}

function hasRichRoleMetadata(obj: Record<string, unknown>): boolean {
  if (typeof obj['0'] === 'string' && obj['0'].trim()) return true
  return Boolean(
    (typeof obj.ability === 'string' && obj.ability.trim()) ||
      (typeof obj.team === 'string' && obj.team.trim()) ||
      (typeof obj.firstNightReminder === 'string' &&
        obj.firstNightReminder.trim()) ||
      (typeof obj.otherNightReminder === 'string' &&
        obj.otherNightReminder.trim()) ||
      (typeof obj.image === 'string' && obj.image.trim()) ||
      (Array.isArray(obj.image) && obj.image.length > 0) ||
      (Array.isArray(obj.reminders) && obj.reminders.length > 0) ||
      (Array.isArray(obj.remindersGlobal) && obj.remindersGlobal.length > 0),
  )
}

function isCustomPlayerRoleObject(
  role: unknown,
): role is Record<string, unknown> {
  if (!isPlainRecord(role)) return false
  const id = readRoleId(role)
  if (!id) return false
  if (role.isCustom === true) return true
  if (
    typeof role.edition === 'string' &&
    role.edition.trim().toLowerCase() === 'custom'
  ) {
    return true
  }
  if (role.isCustom === false) return false
  if (
    typeof role.edition === 'string' &&
    OFFICIAL_EDITION_IDS.has(role.edition.trim().toLowerCase())
  ) {
    return false
  }
  return hasRichRoleMetadata(role)
}

function extractRolesFromState(rawRoles: unknown): unknown[] {
  const out: unknown[] = []
  const seen = new Set<string>()

  const pushEntry = (entry: unknown, fallbackKey?: string) => {
    const id = readRoleEntryId(entry, fallbackKey)
    if (!id) return
    const key = normalizeRoleLookupKey(id)
    if (!key || key === '_meta' || key === 'meta' || seen.has(key)) return
    seen.add(key)
    if (typeof entry === 'string') {
      out.push(id)
      return
    }
    if (isPlainRecord(entry)) {
      out.push(cloneSerializableRoleObject(entry, id))
    }
  }

  if (rawRoles instanceof Map) {
    for (const [k, v] of rawRoles.entries()) {
      pushEntry(v, typeof k === 'string' ? k : undefined)
    }
  } else if (Array.isArray(rawRoles)) {
    for (const item of rawRoles) {
      pushEntry(item)
    }
  }

  return out
}

/**
 * Exact snapshot JSON serializer matching `limpy01/townsquare` v3.3.1 `GameStateModal.vue`
 * and `parseGrimoireStateJsonText`, with full-script fallback from `state.roles` and
 * seat-level custom role metadata preservation.
 */
export function serializeTownsquareSnapshot(
  state: TownsquareState,
  getters?: Record<string, unknown>,
): SerializedTownsquareSnapshot {
  const rawBluffs = Array.isArray(state.players?.bluffs) ? state.players!.bluffs! : []
  const bluffs = rawBluffs
    .map((b) => (b && typeof b.id === 'string' ? b.id : ''))
    .filter((id): id is string => Boolean(id))

  const isOfficial = Boolean(state.edition?.isOfficial)
  const edition: Record<string, unknown> = isOfficial
    ? { id: state.edition?.id }
    : isPlainRecord(state.edition)
      ? { ...state.edition }
      : {}

  const rawPlayers = Array.isArray(state.players?.players) ? state.players!.players! : []

  let roles: unknown = ''
  if (!isOfficial) {
    let roleList: unknown[] | null = null
    if (
      Array.isArray(getters?.customRolesStripped) &&
      getters.customRolesStripped.length > 0
    ) {
      roleList = [...getters.customRolesStripped]
    } else {
      const extracted = extractRolesFromState(state.roles)
      if (extracted.length > 0) {
        roleList = extracted
      }
    }

    const roleIndexByKey = new Map<string, { idx: number; rich: boolean }>()
    if (roleList) {
      for (let i = 0; i < roleList.length; i++) {
        const entry = roleList[i]
        const id = readRoleEntryId(entry)
        if (!id) continue
        const key = normalizeRoleLookupKey(id)
        if (!key || roleIndexByKey.has(key)) continue
        const rich =
          isPlainRecord(entry) &&
          (hasRichRoleMetadata(entry) ||
            (typeof entry.name === 'string' && entry.name.trim().length > 0))
        roleIndexByKey.set(key, { idx: i, rich })
      }
    }

    const ensureCustomRoleInList = (candidate: unknown) => {
      if (!isCustomPlayerRoleObject(candidate)) return
      const id = readRoleId(candidate)
      const key = normalizeRoleLookupKey(id)
      if (!key) return
      const existing = roleIndexByKey.get(key)
      if (!existing) {
        if (!roleList) roleList = []
        roleIndexByKey.set(key, { idx: roleList.length, rich: true })
        roleList.push(cloneSerializableRoleObject(candidate, id))
      } else if (!existing.rich && roleList) {
        roleList[existing.idx] = cloneSerializableRoleObject(candidate, id)
        existing.rich = true
      }
    }

    for (const p of rawPlayers) {
      ensureCustomRoleInList(p?.role)
    }
    for (const b of rawBluffs) {
      ensureCustomRoleInList(b)
    }

    roles = roleList && roleList.length > 0 ? roleList : ''
  }

  const rawFabled = Array.isArray(state.players?.fabled) ? state.players!.fabled! : []
  const fabled: Array<Record<string, unknown>> = []
  for (const f of rawFabled) {
    if (!f) continue
    if (f.isCustom) {
      fabled.push({ ...f })
    } else if (f.id) {
      fabled.push({ id: f.id })
    }
  }

  const players = rawPlayers.map((p) => {
    let roleVal: unknown = {}
    if (typeof p?.role === 'string') {
      roleVal = p.role || {}
    } else if (isPlainRecord(p?.role) && typeof p.role.id === 'string' && p.role.id) {
      roleVal =
        isOfficial && isCustomPlayerRoleObject(p.role)
          ? cloneSerializableRoleObject(p.role)
          : p.role.id
    }
    return {
      ...p,
      role: roleVal,
    }
  })

  return {
    bluffs,
    edition,
    roles,
    fabled,
    players,
  }
}

/** Extract normalized per-seat cache entries from `state.players.players`. */
export function extractSeatSnapshots(
  players: readonly TownsquarePlayer[] | undefined,
): SeatSnapshotCacheEntry[] {
  if (!Array.isArray(players)) return []
  return players.map((p, seatIndex) => ({
    seatIndex,
    playerId: typeof p?.id === 'string' ? p.id.trim() : '',
    playerName: typeof p?.name === 'string' ? p.name.trim() : '',
    roleId: readRoleId(p?.role),
    isDead: Boolean(p?.isDead),
    reminders: normalizeReminderTokens(p?.reminders, p?.stReminders),
  }))
}

/** Build normalized roster seats snapshot for `roster_sync` events. */
export function buildRosterSeats(
  players: readonly TownsquarePlayer[] | undefined,
): BridgeRosterSeat[] {
  if (!Array.isArray(players)) return []
  return players.map((p, seatIndex) => {
    const grimoirePlayerId = typeof p?.id === 'string' ? p.id.trim() : ''
    return {
      seatIndex,
      grimoirePlayerId,
      playerName: typeof p?.name === 'string' ? p.name.trim() : '',
      roleId: readRoleId(p?.role),
      isDead: Boolean(p?.isDead),
      isSeated: Boolean(grimoirePlayerId),
    }
  })
}

/** Extract a non-negative integer index pair from Townsquare swap/move payloads. */
export function extractPairIndices(payload: unknown): [number, number] | null {
  const toNonNegInt = (val: unknown): number | null =>
    typeof val === 'number' && Number.isInteger(val) && val >= 0 ? val : null

  if (Array.isArray(payload) && payload.length >= 2) {
    const first = toNonNegInt(payload[0])
    const second = toNonNegInt(payload[1])
    if (first !== null && second !== null) {
      return [first, second]
    }
    return null
  }

  if (isPlainRecord(payload)) {
    const pairs: Array<[unknown, unknown]> = [
      [payload.from, payload.to],
      [payload.fromIndex, payload.toIndex],
      [payload.indexA, payload.indexB],
      [payload.a, payload.b],
      [payload.first, payload.second],
    ]
    for (const [rawA, rawB] of pairs) {
      const a = toNonNegInt(rawA)
      const b = toNonNegInt(rawB)
      if (a !== null && b !== null) {
        return [a, b]
      }
    }
  }

  return null
}

/** Extract normalized non-empty demon bluff role IDs from Townsquare state. */
export function extractBluffIds(state: TownsquareState): string[] {
  const rawBluffs = Array.isArray(state.players?.bluffs) ? state.players!.bluffs! : []
  const ids: string[] = []
  for (const b of rawBluffs) {
    if (typeof b === 'string') {
      const trimmed = b.trim()
      if (trimmed) ids.push(trimmed)
    } else if (isPlainRecord(b) && typeof b.id === 'string') {
      const trimmed = b.id.trim()
      if (trimmed) ids.push(trimmed)
    }
  }
  return ids
}

function diffReminderLists(
  prevList: readonly BridgeReminderToken[],
  nextList: readonly BridgeReminderToken[],
): {
  added: BridgeReminderToken[]
  removed: BridgeReminderToken[]
} {
  const prevBuckets = new Map<string, BridgeReminderToken[]>()
  for (const token of prevList) {
    const key = reminderMultisetKey(token)
    const arr = prevBuckets.get(key)
    if (arr) arr.push(token)
    else prevBuckets.set(key, [token])
  }

  const added: BridgeReminderToken[] = []
  for (const token of nextList) {
    const key = reminderMultisetKey(token)
    const bucket = prevBuckets.get(key)
    if (bucket && bucket.length > 0) {
      bucket.pop()
    } else {
      added.push({ role: token.role, name: token.name })
    }
  }

  const removed: BridgeReminderToken[] = []
  for (const remaining of prevBuckets.values()) {
    for (const token of remaining) {
      removed.push({ role: token.role, name: token.name })
    }
  }

  return { added, removed }
}

/**
 * Compute per-seat state diffs (`roleId`, `isDead`, merged `reminders` + `stReminders`)
 * between two normalized seat caches.
 */
export function diffSeatSnapshots(
  prev: readonly SeatSnapshotCacheEntry[],
  next: readonly SeatSnapshotCacheEntry[],
): SeatStateDiffPayload[] {
  const diffs: SeatStateDiffPayload[] = []

  for (let i = 0; i < next.length; i++) {
    const cur = next[i]!
    const old = prev[i]

    if (!old) {
      const hasRole = cur.roleId.length > 0
      const hasDead = cur.isDead
      const hasRem = cur.reminders.length > 0
      if (!hasRole && !hasDead && !hasRem) continue
      diffs.push({
        kind: 'seat_state_diff',
        seatIndex: cur.seatIndex,
        playerName: cur.playerName,
        ...(hasRole ? { roleId: cur.roleId, prevRoleId: '' } : {}),
        ...(hasDead ? { isDead: true, prevIsDead: false } : {}),
        ...(hasRem ? { addedReminders: cur.reminders.map((r) => ({ ...r })) } : {}),
      })
      continue
    }

    const roleChanged = cur.roleId !== old.roleId
    const deadChanged = cur.isDead !== old.isDead
    const { added, removed } = diffReminderLists(old.reminders, cur.reminders)

    if (!roleChanged && !deadChanged && added.length === 0 && removed.length === 0) {
      continue
    }

    diffs.push({
      kind: 'seat_state_diff',
      seatIndex: cur.seatIndex,
      playerName: cur.playerName || old.playerName,
      ...(roleChanged ? { roleId: cur.roleId, prevRoleId: old.roleId } : {}),
      ...(deadChanged ? { isDead: cur.isDead, prevIsDead: old.isDead } : {}),
      ...(added.length > 0 ? { addedReminders: added } : {}),
      ...(removed.length > 0 ? { removedReminders: removed } : {}),
    })
  }

  return diffs
}

function isLikelyTownsquareStore(candidate: unknown): candidate is TownsquareStore {
  if (!isPlainRecord(candidate)) return false
  if (typeof candidate.subscribe !== 'function') return false
  if (!isPlainRecord(candidate.state)) return false
  const st = candidate.state
  return isPlainRecord(st.players) && isPlainRecord(st.session)
}

/**
 * Locate the Vue 2 + Vuex 3 store on `botcgrimoire.top`:
 * prefers `#app.__vue__.$store`, falls back to scanning DOM elements for `.__vue__.$store`.
 */
export function findTownsquareStore(doc?: Document | null): TownsquareStore | null {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null)
  if (!targetDoc) return null

  const appEl = targetDoc.getElementById('app') as
    | (HTMLElement & { __vue__?: { $store?: unknown } })
    | null
  const appStore = appEl?.__vue__?.$store
  if (isLikelyTownsquareStore(appStore)) {
    return appStore
  }

  const all = targetDoc.querySelectorAll('*')
  const limit = Math.min(all.length, 400)
  for (let i = 0; i < limit; i++) {
    const el = all[i] as Element & { __vue__?: { $store?: unknown } }
    const candidate = el?.__vue__?.$store
    if (isLikelyTownsquareStore(candidate)) {
      return candidate
    }
  }
  return null
}

/**
 * Send a Storyteller private chat message through `limpy01/townsquare` Vuex mutations,
 * preserving Wraith fairness mirrors for active eligible Wraith players outside the target's group.
 */
export function sendTownsquareStorytellerChat(
  store: TownsquareStore,
  target: SendTownsquareChatTarget,
  onGuidedSent?: (record: GuidedSentRecord) => void,
): SendTownsquareChatResult {
  if (store.state.session?.isSpectator !== false) {
    return {
      ok: false,
      error: '当前魔典处于旁观者模式，禁止发送说书人私聊',
    }
  }
  if (typeof store.commit !== 'function') {
    return {
      ok: false,
      error: '魔典页面 Vuex store 不可写入，无法发送私聊',
    }
  }

  const players = Array.isArray(store.state.players?.players)
    ? store.state.players!.players!
    : []

  let matchedIndex = -1
  const reqPlayerId = typeof target.playerId === 'string' ? target.playerId.trim() : ''
  if (reqPlayerId) {
    matchedIndex = players.findIndex((p) => typeof p?.id === 'string' && p.id.trim() === reqPlayerId)
  }
  if (
    matchedIndex < 0 &&
    typeof target.seatIndex === 'number' &&
    Number.isInteger(target.seatIndex) &&
    target.seatIndex >= 0 &&
    target.seatIndex < players.length
  ) {
    matchedIndex = target.seatIndex
  }
  const reqNameNorm =
    typeof target.playerName === 'string' ? target.playerName.trim().toLowerCase() : ''
  if (matchedIndex < 0 && reqNameNorm) {
    matchedIndex = players.findIndex(
      (p) => typeof p?.name === 'string' && p.name.trim().toLowerCase() === reqNameNorm,
    )
  }

  const matched = matchedIndex >= 0 ? players[matchedIndex] : undefined
  const targetId = typeof matched?.id === 'string' ? matched.id.trim() : ''
  if (!matched || !targetId) {
    const rawName =
      (typeof matched?.name === 'string' && matched.name.trim()) ||
      (typeof target.playerName === 'string' && target.playerName.trim()) ||
      ''
    const seatNum =
      matchedIndex >= 0
        ? matchedIndex + 1
        : typeof target.seatIndex === 'number' && target.seatIndex >= 0
          ? target.seatIndex + 1
          : 0
    const label =
      seatNum > 0 && rawName
        ? `${seatNum}号 ${rawName}`
        : seatNum > 0
          ? `${seatNum}号座`
          : rawName || '目标座位'
    return {
      ok: false,
      error: `「${label}」尚未入座（空座位），无法发送魔典私聊；可改用「仅写入日志」`,
    }
  }

  const cleanText = typeof target.text === 'string' ? target.text.replace(/\r\n/g, '\n').trim() : ''
  if (!cleanText) {
    return {
      ok: false,
      error: '私聊内容不能为空',
    }
  }

  const stName =
    (typeof store.state.session?.playerName === 'string' &&
      store.state.session.playerName.trim()) ||
    '说书人'
  const prefix = `${stName}: `
  const maxBodyLen = Math.max(1, MAX_CHAT_MESSAGE_LEN - prefix.length)
  const finalBody =
    cleanText.length > maxBodyLen
      ? maxBodyLen > 1
        ? `${cleanText.slice(0, maxBodyLen - 1)}…`
        : cleanText.slice(0, 1)
      : cleanText
  const formattedMessage = `${prefix}${finalBody}`

  const sendingPlayerId =
    (typeof store.state.session?.playerId === 'string' &&
      store.state.session.playerId.trim()) ||
    'storyteller'

  store.commit('session/createChatHistory', targetId)

  onGuidedSent?.({
    receivingPlayerId: targetId,
    message: formattedMessage,
    ...(target.requestId ? { requestId: target.requestId } : {}),
  })

  store.commit('session/updateChatSent', {
    message: formattedMessage,
    sendingPlayerId,
    receivingPlayerId: targetId,
  })

  // Wraith fairness mirror: notify eligible active Wraith players outside target's chatGroup
  const targetChatGroup =
    typeof matched.chatGroup === 'string' ? matched.chatGroup.trim() : ''
  let wraithNotifiedCount = 0
  for (const p of players) {
    const wraithId = typeof p?.id === 'string' ? p.id.trim() : ''
    if (!wraithId || wraithId === targetId) continue
    if (!p?.isWraith || !p?.isUsingWraith || !p?.isAllowRole) continue
    const wraithGroup = typeof p.chatGroup === 'string' ? p.chatGroup.trim() : ''
    if (targetChatGroup && wraithGroup === targetChatGroup) continue

    store.commit('session/updateChatSent', {
      message: `[亡魂][（说书人）${formattedMessage}]`,
      sendingPlayerId,
      receivingPlayerId: wraithId,
    })
    wraithNotifiedCount += 1
  }

  const playerName =
    (typeof matched.name === 'string' && matched.name.trim()) ||
    (typeof target.playerName === 'string' && target.playerName.trim()) ||
    `${matchedIndex + 1}号`

  return {
    ok: true,
    playerId: targetId,
    seatIndex: matchedIndex,
    playerName,
    formattedMessage,
    wraithNotifiedCount,
  }
}

function normalizeVoteType(raw: unknown): '处决' | '流放' {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase()
    if (lower.includes('流放') || lower.includes('exile')) {
      return '流放'
    }
  }
  return '处决'
}

function normalizeVoteMode(raw: unknown): '睁眼' | '闭眼' {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase()
    if (lower.includes('闭眼') || lower.includes('closed') || lower.includes('blind')) {
      return '闭眼'
    }
  }
  return '睁眼'
}

function extractCompletedVotePayload(
  candidate: unknown,
): Omit<GrimoireBridgeVoteRecordedEvent, 'seq' | 'sessionNonce' | 'occurredAt'> | null {
  if (!isPlainRecord(candidate)) return null

  const nominator =
    typeof candidate.nominator === 'string' ? candidate.nominator.trim() : ''
  const nominee =
    typeof candidate.nominee === 'string' ? candidate.nominee.trim() : ''
  if (!nominator || !nominee) return null

  const rawVoted = candidate.votedPlayers
  const votedPlayers: string[] = []
  if (Array.isArray(rawVoted)) {
    for (const entry of rawVoted) {
      if (typeof entry === 'string' && entry.trim()) {
        votedPlayers.push(entry.trim())
      } else if (isPlainRecord(entry) && typeof entry.name === 'string' && entry.name.trim()) {
        votedPlayers.push(entry.name.trim())
      }
    }
  }

  const hasNumericVotes = typeof candidate.votes === 'number' && Number.isFinite(candidate.votes)
  const hasNumericMajority =
    typeof candidate.majority === 'number' && Number.isFinite(candidate.majority)
  if (!hasNumericVotes && !Array.isArray(rawVoted)) {
    return null
  }

  const votes = hasNumericVotes
    ? Math.max(0, Math.round(candidate.votes as number))
    : votedPlayers.length
  const majority = hasNumericMajority
    ? Math.max(0, Math.round(candidate.majority as number))
    : 0

  let timestamp: string | undefined
  if (typeof candidate.timestamp === 'string' && candidate.timestamp.trim()) {
    timestamp = candidate.timestamp.trim()
  } else if (candidate.timestamp instanceof Date) {
    timestamp = candidate.timestamp.toISOString()
  } else if (typeof candidate.timestamp === 'number' && Number.isFinite(candidate.timestamp)) {
    timestamp = new Date(candidate.timestamp).toISOString()
  }

  return {
    kind: 'vote_recorded',
    ...(timestamp ? { timestamp } : {}),
    nominator,
    nominee,
    type: normalizeVoteType(candidate.type),
    mode: normalizeVoteMode(candidate.mode),
    votes,
    majority,
    votedPlayers,
  }
}

/** Bounded local pending queue for retrying transient delivery failures. */
export function createPendingEventBuffer(maxSize = 300): PendingEventBuffer {
  const cap = Math.max(10, maxSize)
  let queue: GrimoireBridgeEvent[] = []

  return {
    enqueue(event) {
      queue.push(event)
      if (queue.length > cap) {
        queue = queue.slice(queue.length - cap)
      }
    },
    peek(limit = 50) {
      return queue.slice(0, Math.max(1, limit))
    },
    ackUpTo(seq, sessionNonce) {
      queue = queue.filter((ev) => {
        if (sessionNonce && ev.sessionNonce !== sessionNonce) return true
        return ev.seq > seq
      })
    },
    size() {
      return queue.length
    },
    clear() {
      queue = []
    },
  }
}

interface PersistedCollectorMeta {
  sessionNonce: string
  lastSeq: number
}

function loadPersistedMeta(
  storage: StorageLike | null,
  storageKey: string,
  createNonce: () => string,
): PersistedCollectorMeta {
  if (storage) {
    try {
      const raw = storage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedCollectorMeta>
        if (
          typeof parsed.sessionNonce === 'string' &&
          parsed.sessionNonce.trim().length > 0 &&
          typeof parsed.lastSeq === 'number' &&
          Number.isInteger(parsed.lastSeq) &&
          parsed.lastSeq >= 0
        ) {
          return {
            sessionNonce: parsed.sessionNonce,
            lastSeq: parsed.lastSeq,
          }
        }
      }
    } catch {
      // Ignore malformed persisted collector metadata
    }
  }
  const fresh: PersistedCollectorMeta = {
    sessionNonce: createNonce(),
    lastSeq: 0,
  }
  savePersistedMeta(storage, storageKey, fresh)
  return fresh
}

function savePersistedMeta(
  storage: StorageLike | null,
  storageKey: string,
  meta: PersistedCollectorMeta,
): void {
  if (!storage) return
  try {
    storage.setItem(storageKey, JSON.stringify(meta))
  } catch {
    // Ignore quota or privacy errors
  }
}

interface RecentStSentEntry {
  receivingPlayerId: string
  message: string
  atMs: number
  origin: 'native' | 'guided_console'
  requestId?: string
}

interface RecentLeftPlayerEntry {
  grimoirePlayerId: string
  playerName: string
  fromSeatIndex: number
  atMs: number
}

/**
 * Subscribe to a Townsquare Vuex store and emit Contract C `GrimoireBridgeEvent`s.
 * Stays completely dormant whenever `state.session.isSpectator !== false`.
 */
export function createTownsquareObserver(
  options: TownsquareObserverOptions,
): TownsquareObserver {
  const { store, onEvent, onStatusChange } = options
  const storage = options.storage === undefined ? getDefaultSessionStorage() : options.storage
  const storageKey = options.storageKey ?? COLLECTOR_STORAGE_KEY
  const now = options.now ?? (() => Date.now())
  const createNonce = options.createNonce ?? defaultCreateNonce
  const chatSentTtlMs = options.chatSentTtlMs ?? RECENT_ST_SENT_TTL_MS

  const meta = loadPersistedMeta(storage, storageKey, createNonce)
  let seatCache = extractSeatSnapshots(store.state.players?.players)
  let lastVoteHistoryLen = Array.isArray(store.state.session?.voteHistory)
    ? store.state.session!.voteHistory!.length
    : 0
  let recentStSent: RecentStSentEntry[] = []
  let recentLeftPlayers: RecentLeftPlayerEntry[] = []

  const isStoryteller = (state: TownsquareState): boolean =>
    state.session?.isSpectator === false

  const readStatus = (state: TownsquareState): TownsquareStatusSnapshot => ({
    grimoireReady: true,
    isSpectator: state.session?.isSpectator !== false,
    playerCount: Array.isArray(state.players?.players) ? state.players!.players!.length : 0,
    isNight: Boolean(state.grimoire?.isNight),
    sessionId: typeof state.session?.sessionId === 'string' ? state.session.sessionId : '',
  })

  let lastStatus = readStatus(store.state)

  const notifyStatusIfChanged = (state: TownsquareState) => {
    if (!onStatusChange) return
    const nextStatus = readStatus(state)
    if (
      nextStatus.isSpectator !== lastStatus.isSpectator ||
      nextStatus.playerCount !== lastStatus.playerCount ||
      nextStatus.isNight !== lastStatus.isNight ||
      nextStatus.sessionId !== lastStatus.sessionId
    ) {
      lastStatus = nextStatus
      onStatusChange(nextStatus)
    }
  }

  const nextEnvelope = (): GrimoireBridgeEventBase => {
    meta.lastSeq += 1
    savePersistedMeta(storage, storageKey, meta)
    return {
      seq: meta.lastSeq,
      sessionNonce: meta.sessionNonce,
      occurredAt: new Date(now()).toISOString(),
    }
  }

  const pruneRecentStSent = (currentMs: number) => {
    recentStSent = recentStSent.filter((entry) => currentMs - entry.atMs <= chatSentTtlMs)
  }

  const recordRecentStSent = (entry: Omit<RecentStSentEntry, 'atMs'>) => {
    const currentMs = now()
    pruneRecentStSent(currentMs)
    recentStSent.push({
      ...entry,
      atMs: currentMs,
    })
    if (recentStSent.length > 50) {
      recentStSent = recentStSent.slice(-50)
    }
  }

  const matchRecentStSent = (
    playerId: string,
    rawMessage: string,
    parsedText: string,
    currentMs: number,
  ): RecentStSentEntry | null => {
    pruneRecentStSent(currentMs)
    const rawTrimmed = rawMessage.trim()
    const textTrimmed = parsedText.trim()

    const idx = recentStSent.findIndex((entry) => {
      const idMatch = !entry.receivingPlayerId || entry.receivingPlayerId === playerId
      if (!idMatch) return false
      const sentTrimmed = entry.message.trim()
      if (!sentTrimmed) return false
      const sentParsed = parseTownsquareChatLine(sentTrimmed)
      return (
        sentTrimmed === rawTrimmed ||
        sentTrimmed === textTrimmed ||
        (sentParsed.text.length > 0 && sentParsed.text === textTrimmed)
      )
    })

    if (idx >= 0) {
      const [matched] = recentStSent.splice(idx, 1)
      return matched ?? null
    }
    return null
  }

  const unsubscribe = store.subscribe((mutation, state) => {
    const { type, payload } = mutation
    notifyStatusIfChanged(state)

    if (!isStoryteller(state)) {
      if (ALL_SEAT_CACHE_MUTATION_TYPES.has(type)) {
        seatCache = extractSeatSnapshots(state.players?.players)
      }
      if (Array.isArray(state.session?.voteHistory)) {
        lastVoteHistoryLen = state.session!.voteHistory!.length
      }
      return
    }

    if (type === 'toggleNight') {
      onEvent({
        ...nextEnvelope(),
        kind: 'phase_toggle',
        isNight: Boolean(state.grimoire?.isNight),
      })
      return
    }

    if (type === 'session/addVotes') {
      let votePayload = extractCompletedVotePayload(payload)
      if (!votePayload && Array.isArray(payload) && payload.length > 0) {
        votePayload = extractCompletedVotePayload(payload[payload.length - 1])
      }
      const history = Array.isArray(state.session?.voteHistory)
        ? state.session!.voteHistory!
        : null
      if (!votePayload && history && history.length > lastVoteHistoryLen) {
        votePayload = extractCompletedVotePayload(history[history.length - 1])
      }
      if (history) {
        lastVoteHistoryLen = history.length
      }
      if (votePayload) {
        onEvent({
          ...nextEnvelope(),
          ...votePayload,
        })
      }
      return
    }

    if (type === 'session/setMarkedPlayer') {
      let seatIndex = -1
      if (typeof payload === 'number' && Number.isInteger(payload)) {
        seatIndex = payload
      } else if (isPlainRecord(payload) && typeof payload.val === 'number') {
        seatIndex = payload.val
      } else if (typeof state.session?.markedPlayer === 'number') {
        seatIndex = state.session.markedPlayer
      }
      const players = Array.isArray(state.players?.players) ? state.players!.players! : []
      const target = seatIndex >= 0 && seatIndex < players.length ? players[seatIndex] : undefined
      const playerName =
        target && typeof target.name === 'string' && target.name.trim()
          ? target.name.trim()
          : undefined

      onEvent({
        ...nextEnvelope(),
        kind: 'execution_marked',
        seatIndex,
        ...(playerName ? { playerName } : {}),
      })
      return
    }

    if (type === 'players/swap') {
      const pair = extractPairIndices(payload)
      const seats = buildRosterSeats(state.players?.players)
      seatCache = extractSeatSnapshots(state.players?.players)
      onEvent({
        ...nextEnvelope(),
        kind: 'roster_sync',
        reason: 'seat_swap',
        seats,
        ...(pair ? { swapIndices: pair } : {}),
      })
      return
    }

    if (type === 'players/move') {
      const pair = extractPairIndices(payload)
      const seats = buildRosterSeats(state.players?.players)
      seatCache = extractSeatSnapshots(state.players?.players)
      onEvent({
        ...nextEnvelope(),
        kind: 'roster_sync',
        reason: 'seat_move',
        seats,
        ...(pair ? { moveFrom: pair[0], moveTo: pair[1] } : {}),
      })
      return
    }

    if (type in ROSTER_STRUCTURAL_MUTATION_MAP) {
      const reason = ROSTER_STRUCTURAL_MUTATION_MAP[type]!
      const seats = buildRosterSeats(state.players?.players)
      seatCache = extractSeatSnapshots(state.players?.players)
      onEvent({
        ...nextEnvelope(),
        kind: 'roster_sync',
        reason,
        seats,
      })
      return
    }

    if (type === 'players/setBluff') {
      onEvent({
        ...nextEnvelope(),
        kind: 'roster_sync',
        reason: 'bluffs_changed',
        seats: buildRosterSeats(state.players?.players),
        bluffs: extractBluffIds(state),
      })
      return
    }

    if (SEAT_MUTATION_TYPES.has(type)) {
      const nextSeats = extractSeatSnapshots(state.players?.players)
      if (nextSeats.length !== seatCache.length) {
        const seats = buildRosterSeats(state.players?.players)
        seatCache = nextSeats
        onEvent({
          ...nextEnvelope(),
          kind: 'roster_sync',
          reason: 'bulk_set',
          seats,
        })
        return
      }

      const currentMs = now()
      recentLeftPlayers = recentLeftPlayers.filter(
        (entry) => currentMs - entry.atMs <= RECENT_LEFT_PLAYER_TTL_MS,
      )

      let occupancyOrNameChanged = false
      // Pass 1: record seats transitioning from seated -> empty
      for (let i = 0; i < nextSeats.length; i++) {
        const oldSeat = seatCache[i]!
        const curSeat = nextSeats[i]!
        if (oldSeat.playerId !== curSeat.playerId || oldSeat.playerName !== curSeat.playerName) {
          occupancyOrNameChanged = true
        }
        if (oldSeat.playerId && !curSeat.playerId) {
          recentLeftPlayers.push({
            grimoirePlayerId: oldSeat.playerId,
            playerName: oldSeat.playerName,
            fromSeatIndex: i,
            atMs: currentMs,
          })
        }
      }
      if (recentLeftPlayers.length > 30) {
        recentLeftPlayers = recentLeftPlayers.slice(-30)
      }

      // Pass 2: match seats transitioning from empty -> seated against recentLeftPlayers
      let relocatedPlayer: GrimoireBridgeRosterSyncEvent['relocatedPlayer']
      for (let i = 0; i < nextSeats.length; i++) {
        const oldSeat = seatCache[i]!
        const curSeat = nextSeats[i]!
        if (!oldSeat.playerId && curSeat.playerId) {
          let matchIdx = recentLeftPlayers.findIndex(
            (entry) =>
              entry.fromSeatIndex !== i && entry.grimoirePlayerId === curSeat.playerId,
          )
          if (matchIdx < 0 && curSeat.playerName) {
            matchIdx = recentLeftPlayers.findIndex(
              (entry) =>
                entry.fromSeatIndex !== i &&
                entry.playerName.length > 0 &&
                entry.playerName === curSeat.playerName,
            )
          }
          if (matchIdx >= 0) {
            const [matched] = recentLeftPlayers.splice(matchIdx, 1)
            if (matched) {
              relocatedPlayer = {
                grimoirePlayerId: curSeat.playerId,
                playerName: curSeat.playerName || matched.playerName,
                fromSeatIndex: matched.fromSeatIndex,
                toSeatIndex: i,
              }
            }
          }
        }
      }

      if (occupancyOrNameChanged) {
        onEvent({
          ...nextEnvelope(),
          kind: 'roster_sync',
          reason: 'occupancy_or_name',
          seats: buildRosterSeats(state.players?.players),
          ...(relocatedPlayer ? { relocatedPlayer } : {}),
        })
      }

      const diffs = diffSeatSnapshots(seatCache, nextSeats)
      seatCache = nextSeats
      for (const diff of diffs) {
        onEvent({
          ...nextEnvelope(),
          ...diff,
        })
      }
      return
    }

    if (type === 'session/updateChatSent') {
      if (!isPlainRecord(payload)) return
      const receivingPlayerId =
        typeof payload.receivingPlayerId === 'string'
          ? payload.receivingPlayerId
          : typeof payload.playerId === 'string'
            ? payload.playerId
            : ''
      const message = typeof payload.message === 'string' ? payload.message : ''
      if (
        !message.trim() ||
        isWraithMirrorLine(message) ||
        isSystemGroupNoticeLine(message)
      ) {
        return
      }

      // Skip group-chat relay forwards where another player's sender prefix differs from ST
      const stSessionName =
        typeof state.session?.playerName === 'string' ? state.session.playerName.trim() : ''
      const parsedSent = parseTownsquareChatLine(message)
      if (
        parsedSent.senderName &&
        stSessionName &&
        parsedSent.senderName !== stSessionName
      ) {
        return
      }

      // Avoid duplicating an identical guided_console entry just registered by sendChat()
      const currentMs = now()
      pruneRecentStSent(currentMs)
      const alreadyGuided = recentStSent.some(
        (entry) =>
          entry.origin === 'guided_console' &&
          entry.receivingPlayerId === receivingPlayerId &&
          entry.message.trim() === message.trim(),
      )
      if (alreadyGuided) return

      recordRecentStSent({
        receivingPlayerId,
        message,
        origin: 'native',
      })
      return
    }

    if (type === 'session/updateChatReceived') {
      if (!isPlainRecord(payload)) return
      const rawMessage = typeof payload.message === 'string' ? payload.message : ''
      if (
        !rawMessage.trim() ||
        isWraithMirrorLine(rawMessage) ||
        isSystemGroupNoticeLine(rawMessage)
      ) {
        return
      }
      const playerId =
        typeof payload.playerId === 'string'
          ? payload.playerId
          : typeof payload.sendingPlayerId === 'string'
            ? payload.sendingPlayerId
            : ''

      const parsed = parseTownsquareChatLine(rawMessage)
      const currentMs = now()
      const players = Array.isArray(state.players?.players) ? state.players!.players! : []
      const seatIndex = playerId
        ? players.findIndex((p) => p?.id === playerId)
        : -1
      const matchedPlayer = seatIndex >= 0 ? players[seatIndex] : undefined
      const matchedPlayerName =
        matchedPlayer && typeof matchedPlayer.name === 'string'
          ? matchedPlayer.name.trim()
          : ''

      const stSessionName =
        typeof state.session?.playerName === 'string' ? state.session.playerName.trim() : ''

      // Skip cross-member group-chat echoes where senderName belongs to a DIFFERENT seated player
      if (
        parsed.senderName &&
        parsed.senderName !== matchedPlayerName &&
        (!stSessionName || parsed.senderName !== stSessionName)
      ) {
        const isOtherSeatedPlayer = players.some(
          (p) =>
            p?.id !== playerId &&
            typeof p?.name === 'string' &&
            p.name.trim() === parsed.senderName,
        )
        if (isOtherSeatedPlayer) {
          return
        }
      }

      let direction: 'st_to_player' | 'player_to_st' = 'player_to_st'
      let origin: 'native' | 'guided_console' = 'native'
      let requestId: string | undefined

      const matchedSent = matchRecentStSent(playerId, rawMessage, parsed.text, currentMs)
      if (matchedSent) {
        direction = 'st_to_player'
        origin = matchedSent.origin
        requestId = matchedSent.requestId
      } else if (
        parsed.senderName &&
        stSessionName &&
        parsed.senderName === stSessionName &&
        parsed.senderName !== matchedPlayerName
      ) {
        direction = 'st_to_player'
      }

      const playerName = matchedPlayerName || parsed.senderName || playerId || '未知玩家'
      const senderName =
        parsed.senderName ||
        (direction === 'st_to_player' ? stSessionName || '说书人' : playerName)
      const text = parsed.text || rawMessage.trim()

      onEvent({
        ...nextEnvelope(),
        kind: 'st_chat_message',
        playerId,
        ...(seatIndex >= 0 ? { seatIndex } : {}),
        playerName,
        direction,
        senderName,
        text,
        origin,
        ...(requestId ? { requestId } : {}),
      })
    }
  })

  return {
    emitSnapshot(roomLabel?: string): GrimoireBridgeSnapshotEvent | null {
      if (!isStoryteller(store.state)) {
        return null
      }
      seatCache = extractSeatSnapshots(store.state.players?.players)
      if (Array.isArray(store.state.session?.voteHistory)) {
        lastVoteHistoryLen = store.state.session!.voteHistory!.length
      }

      const snapshotObj = serializeTownsquareSnapshot(store.state, store.getters)
      const resolvedLabel =
        roomLabel?.trim() ||
        (typeof store.state.session?.sessionId === 'string'
          ? store.state.session.sessionId.trim()
          : '')

      const event: GrimoireBridgeSnapshotEvent = {
        ...nextEnvelope(),
        kind: 'snapshot',
        grimoireJson: JSON.stringify(snapshotObj),
        isNight: Boolean(store.state.grimoire?.isNight),
        ...(resolvedLabel ? { roomLabel: resolvedLabel } : {}),
      }
      onEvent(event)
      return event
    },

    sendChat(target: SendTownsquareChatTarget): SendTownsquareChatResult {
      return sendTownsquareStorytellerChat(store, target, (rec) => {
        recordRecentStSent({
          receivingPlayerId: rec.receivingPlayerId,
          message: rec.message,
          origin: 'guided_console',
          ...(rec.requestId ? { requestId: rec.requestId } : {}),
        })
      })
    },

    getStatus(): TownsquareStatusSnapshot {
      return readStatus(store.state)
    },

    getLastSeq(): number {
      return meta.lastSeq
    },

    getSessionNonce(): string {
      return meta.sessionNonce
    },

    stop(): void {
      unsubscribe()
    },
  }
}
