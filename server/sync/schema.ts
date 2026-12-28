import crypto from 'node:crypto'

export const TRASH_RETENTION_DAYS = 30
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000
export const MAX_MATCH_SNAPSHOTS = 10
export const AUTO_SNAPSHOT_MIN_GAP_MS = 5 * 60 * 1000
export const AUTO_SNAPSHOT_EVENT_DELTA = 3
export const MAX_CLIENT_ID_LEN = 128
export const CLIENT_ID_RE = /^[a-zA-Z0-9._:-]{1,128}$/
export const MAX_RAW_SCRIPT_JSON_BYTES = 512 * 1024
export const MAX_MATCH_BODY_BYTES = 3 * 1024 * 1024
export const MAX_PREFS_JSON_BYTES = 512 * 1024

export const SNAPSHOT_REASONS = ['auto', 'pre_restore', 'pre_overwrite', 'manual'] as const
export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number]

export type SyncTrashKind = 'matches' | 'scripts'

export interface SyncValidationError {
  ok: false
  status: number
  error: string
}

export type SyncValidationResult<T> = { ok: true; value: T } | SyncValidationError

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function validateClientId(raw: unknown): SyncValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, status: 400, error: '无效的实体 ID' }
  }
  const clean = raw.trim()
  if (!CLIENT_ID_RE.test(clean)) {
    return { ok: false, status: 400, error: '实体 ID 格式不合法' }
  }
  return { ok: true, value: clean }
}

function validateBaseVersion(raw: unknown): SyncValidationResult<number | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null }
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
    return { ok: false, status: 400, error: 'baseVersion 须为正整数或 null' }
  }
  return { ok: true, value: raw }
}

function normalizeIsoTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const clean = raw.trim()
  if (!clean) return null
  const ms = Date.parse(clean)
  if (!Number.isFinite(ms)) return null
  return clean
}

export interface SnapshotDigest {
  hash: string
  json: string
  byteSize: number
  name: string
  version: string | null
}

/** Serialize a ScriptSnapshot and compute its SHA-256 content hash for deduplication. */
export function computeSnapshotHash(snapshot: Record<string, unknown>): SnapshotDigest {
  const json = JSON.stringify(snapshot)
  const byteSize = Buffer.byteLength(json, 'utf8')
  const hash = crypto.createHash('sha256').update(json, 'utf8').digest('hex')
  const rawName = typeof snapshot.name === 'string' ? snapshot.name.trim() : ''
  const rawVersion =
    typeof snapshot.version === 'string' && snapshot.version.trim()
      ? snapshot.version.trim().slice(0, 64)
      : null
  return {
    hash,
    json,
    byteSize,
    name: rawName || '未命名剧本',
    version: rawVersion,
  }
}

export interface ValidMatchUpsertInput {
  clientId: string
  baseVersion: number | null
  force: boolean
  snapshotReason: 'auto' | 'pre_overwrite' | 'manual'
  title: string | null
  scriptName: string
  scriptVersion: string | null
  snapshot: SnapshotDigest
  bodyJson: string
  playerCount: number
  eventCount: number
  winner: string | null
  isSample: boolean
  clientCreatedAt: string
  clientUpdatedAt: string
}

/** Split a validated Match document into deduplicatable script snapshot + compact match body JSON. */
export function splitMatchForStorage(
  match: Record<string, unknown>,
  snapshot: SnapshotDigest,
): {
  title: string | null
  scriptName: string
  scriptVersion: string | null
  bodyJson: string
  playerCount: number
  eventCount: number
  winner: string | null
  isSample: boolean
  clientCreatedAt: string
  clientUpdatedAt: string
} {
  const bodyObj: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(match)) {
    if (k === 'script') continue
    bodyObj[k] = v
  }
  const bodyJson = JSON.stringify(bodyObj)
  const title =
    typeof match.title === 'string' && match.title.trim()
      ? match.title.trim().slice(0, 120)
      : null
  const players = Array.isArray(match.players) ? match.players : []
  const events = Array.isArray(match.events) ? match.events : []
  const outcome = isPlainObject(match.outcome) ? match.outcome : null
  const winner =
    outcome && typeof outcome.winner === 'string' ? outcome.winner.slice(0, 32) : null
  const meta = isPlainObject(match.meta) ? match.meta : null
  const isSample = Boolean(meta?.isSampleMatch === true)
  const clientCreatedAt =
    normalizeIsoTimestamp(match.createdAt) ?? new Date().toISOString()
  const clientUpdatedAt =
    normalizeIsoTimestamp(match.updatedAt) ?? clientCreatedAt
  return {
    title,
    scriptName: snapshot.name,
    scriptVersion: snapshot.version,
    bodyJson,
    playerCount: players.length,
    eventCount: events.length,
    winner,
    isSample,
    clientCreatedAt,
    clientUpdatedAt,
  }
}

export function validateMatchUpsertBody(
  clientId: string,
  body: unknown,
): SyncValidationResult<ValidMatchUpsertInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const baseVersionCheck = validateBaseVersion(obj.baseVersion)
  if (!baseVersionCheck.ok) return baseVersionCheck

  const match = isPlainObject(obj.match) ? obj.match : null
  if (!match) {
    return { ok: false, status: 400, error: '缺少 match 对局数据' }
  }
  if (typeof match.id !== 'string' || match.id.trim() !== clientId) {
    return { ok: false, status: 400, error: 'match.id 与请求路径不一致' }
  }
  if (match.title !== undefined && typeof match.title !== 'string') {
    return { ok: false, status: 400, error: 'match.title 须为字符串' }
  }
  if (!normalizeIsoTimestamp(match.createdAt) || !normalizeIsoTimestamp(match.updatedAt)) {
    return { ok: false, status: 400, error: 'match 时间戳格式无效' }
  }
  if (!isPlainObject(match.script) || !Array.isArray(match.script.roles)) {
    return { ok: false, status: 400, error: 'match.script 结构无效' }
  }
  if (
    !Array.isArray(match.players) ||
    !Array.isArray(match.phases) ||
    !Array.isArray(match.events)
  ) {
    return { ok: false, status: 400, error: 'match 缺少 players/phases/events 数组' }
  }

  const snapshot = computeSnapshotHash(match.script)
  const split = splitMatchForStorage(match, snapshot)
  if (Buffer.byteLength(split.bodyJson, 'utf8') + snapshot.byteSize > MAX_MATCH_BODY_BYTES) {
    return { ok: false, status: 413, error: '单场对局数据超出 3MB 上限' }
  }

  const force = obj.force === true
  const rawReason = obj.snapshotReason
  const snapshotReason: 'auto' | 'pre_overwrite' | 'manual' =
    rawReason === 'manual' || rawReason === 'pre_overwrite' ? rawReason : 'auto'

  return {
    ok: true,
    value: {
      clientId,
      baseVersion: baseVersionCheck.value,
      force,
      snapshotReason,
      snapshot,
      ...split,
    },
  }
}

export interface ValidScriptUpsertInput {
  clientId: string
  baseVersion: number | null
  force: boolean
  name: string
  scriptVersion: string | null
  contentHash: string | null
  snapshot: SnapshotDigest
  pinned: boolean
  customRoleActionsJson: string | null
  rawJson: string | null
  lastUsedAt: string | null
  clientCreatedAt: string
  clientUpdatedAt: string
}

export function validateScriptUpsertBody(
  clientId: string,
  body: unknown,
): SyncValidationResult<ValidScriptUpsertInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const baseVersionCheck = validateBaseVersion(obj.baseVersion)
  if (!baseVersionCheck.ok) return baseVersionCheck

  const script = isPlainObject(obj.script) ? obj.script : null
  if (!script) {
    return { ok: false, status: 400, error: '缺少 script 剧本数据' }
  }
  if (typeof script.id !== 'string' || script.id.trim() !== clientId) {
    return { ok: false, status: 400, error: 'script.id 与请求路径不一致' }
  }
  const name = typeof script.name === 'string' ? script.name.trim().slice(0, 120) : ''
  if (!name) {
    return { ok: false, status: 400, error: '剧本名称不能为空' }
  }
  const clientCreatedAt = normalizeIsoTimestamp(script.createdAt)
  const clientUpdatedAt = normalizeIsoTimestamp(script.updatedAt)
  if (!clientCreatedAt || !clientUpdatedAt) {
    return { ok: false, status: 400, error: 'script 时间戳格式无效' }
  }
  if (!isPlainObject(script.snapshot) || !Array.isArray(script.snapshot.roles)) {
    return { ok: false, status: 400, error: 'script.snapshot 结构无效' }
  }

  const snapshot = computeSnapshotHash(script.snapshot)
  const scriptVersion =
    typeof script.version === 'string' && script.version.trim()
      ? script.version.trim().slice(0, 64)
      : null
  const contentHash =
    typeof script.contentHash === 'string' && script.contentHash.trim()
      ? script.contentHash.trim().slice(0, 64)
      : null
  const pinned = script.pinned === true
  const customRoleActionsJson = isPlainObject(script.customRoleActions)
    ? JSON.stringify(script.customRoleActions)
    : null

  let rawJson: string | null = null
  if (typeof script.rawJson === 'string' && script.rawJson.length > 0) {
    rawJson =
      Buffer.byteLength(script.rawJson, 'utf8') <= MAX_RAW_SCRIPT_JSON_BYTES
        ? script.rawJson
        : null
  }
  const lastUsedAt = normalizeIsoTimestamp(script.lastUsedAt)

  const totalBytes =
    snapshot.byteSize +
    (customRoleActionsJson ? Buffer.byteLength(customRoleActionsJson, 'utf8') : 0) +
    (rawJson ? Buffer.byteLength(rawJson, 'utf8') : 0)
  if (totalBytes > MAX_MATCH_BODY_BYTES) {
    return { ok: false, status: 413, error: '剧本数据超出大小上限' }
  }

  return {
    ok: true,
    value: {
      clientId,
      baseVersion: baseVersionCheck.value,
      force: obj.force === true,
      name,
      scriptVersion,
      contentHash,
      snapshot,
      pinned,
      customRoleActionsJson,
      rawJson,
      lastUsedAt,
      clientCreatedAt,
      clientUpdatedAt,
    },
  }
}

export interface ValidPreferencesUpsertInput {
  baseVersion: number | null
  force: boolean
  appSettingsJson: string | null
  customAwardsJson: string | null
  playerAliasesJson: string | null
  officialRoleActionsJson: string | null
}

function stripForbiddenPreferenceKeys(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    const lower = k.toLowerCase()
    if (lower.includes('apikey') || lower.includes('api_key') || lower.includes('vision')) {
      continue
    }
    out[k] = v
  }
  return out
}

export function validatePreferencesUpsertBody(
  body: unknown,
): SyncValidationResult<ValidPreferencesUpsertInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const baseVersionCheck = validateBaseVersion(obj.baseVersion)
  if (!baseVersionCheck.ok) return baseVersionCheck

  const prefs = isPlainObject(obj.preferences) ? obj.preferences : null
  if (!prefs) {
    return { ok: false, status: 400, error: '缺少 preferences 数据' }
  }

  const appSettingsJson = isPlainObject(prefs.appSettings)
    ? JSON.stringify(stripForbiddenPreferenceKeys(prefs.appSettings))
    : null
  const customAwardsJson = Array.isArray(prefs.customAwards)
    ? JSON.stringify(prefs.customAwards)
    : null

  let playerAliasesJson: string | null = null
  if (isPlainObject(prefs.playerAliases)) {
    const cleanAliases: Record<string, string> = {}
    for (const [k, v] of Object.entries(prefs.playerAliases)) {
      if (typeof v === 'string' && k.trim() && v.trim()) {
        cleanAliases[k] = v
      }
    }
    playerAliasesJson = JSON.stringify(cleanAliases)
  }

  const officialRoleActionsJson = isPlainObject(prefs.officialScriptRoleActions)
    ? JSON.stringify(prefs.officialScriptRoleActions)
    : null

  const totalBytes =
    (appSettingsJson ? Buffer.byteLength(appSettingsJson, 'utf8') : 0) +
    (customAwardsJson ? Buffer.byteLength(customAwardsJson, 'utf8') : 0) +
    (playerAliasesJson ? Buffer.byteLength(playerAliasesJson, 'utf8') : 0) +
    (officialRoleActionsJson ? Buffer.byteLength(officialRoleActionsJson, 'utf8') : 0)
  if (totalBytes > MAX_PREFS_JSON_BYTES) {
    return { ok: false, status: 413, error: '偏好设置数据超出 512KB 上限' }
  }

  return {
    ok: true,
    value: {
      baseVersion: baseVersionCheck.value,
      force: obj.force === true,
      appSettingsJson,
      customAwardsJson,
      playerAliasesJson,
      officialRoleActionsJson,
    },
  }
}

/** Parse a split match `body_json` without re-attaching `script` (for deduped bootstrap). */
export function hydrateMatchBodyOnly(bodyJson: string): Record<string, unknown> {
  return JSON.parse(bodyJson) as Record<string, unknown>
}

/** Reconstruct a full Match object from split `body_json` and `snapshot_json`. */
export function hydrateMatch(
  bodyJson: string,
  snapshotJson: string,
  overrideUpdatedAt?: string,
): Record<string, unknown> {
  const body = JSON.parse(bodyJson) as Record<string, unknown>
  const script = JSON.parse(snapshotJson) as Record<string, unknown>
  return {
    ...body,
    ...(overrideUpdatedAt ? { updatedAt: overrideUpdatedAt } : {}),
    script,
  }
}

export interface HydrateScriptRow {
  client_id: string
  name: string
  script_version: string | null
  content_hash: string | null
  pinned: number
  custom_role_actions_json: string | null
  raw_json: string | null
  last_used_at: string | null
  client_created_at: string
  client_updated_at: string
}

/** Reconstruct a full SavedCustomScript object from row columns and deduplicated snapshot JSON. */
export function hydrateScript(
  row: HydrateScriptRow,
  snapshotJson: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: row.client_id,
    name: row.name,
    pinned: row.pinned === 1,
    createdAt: row.client_created_at,
    updatedAt: row.client_updated_at,
    snapshot: JSON.parse(snapshotJson) as Record<string, unknown>,
  }
  if (row.script_version) out.version = row.script_version
  if (row.content_hash) out.contentHash = row.content_hash
  if (row.last_used_at) out.lastUsedAt = row.last_used_at
  if (row.raw_json) out.rawJson = row.raw_json
  if (row.custom_role_actions_json) {
    try {
      out.customRoleActions = JSON.parse(row.custom_role_actions_json)
    } catch {
      // Ignore malformed stored JSON
    }
  }
  return out
}

export function hydratePreferencesPayload(row: {
  app_settings_json: string | null
  custom_awards_json: string | null
  player_aliases_json: string | null
  official_role_actions_json: string | null
}): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (row.app_settings_json) out.appSettings = JSON.parse(row.app_settings_json)
  if (row.custom_awards_json) out.customAwards = JSON.parse(row.custom_awards_json)
  if (row.player_aliases_json) out.playerAliases = JSON.parse(row.player_aliases_json)
  if (row.official_role_actions_json) {
    out.officialScriptRoleActions = JSON.parse(row.official_role_actions_json)
  }
  return out
}
