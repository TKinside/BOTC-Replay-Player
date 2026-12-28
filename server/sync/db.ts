import crypto from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { AuthUser } from '../accounts/schema.ts'
import {
  AUTO_SNAPSHOT_EVENT_DELTA,
  AUTO_SNAPSHOT_MIN_GAP_MS,
  hydrateMatch,
  hydrateMatchBodyOnly,
  hydratePreferencesPayload,
  hydrateScript,
  MAX_MATCH_SNAPSHOTS,
  TRASH_RETENTION_MS,
  type SnapshotDigest,
  type SnapshotReason,
  type SyncTrashKind,
  type ValidMatchUpsertInput,
  type ValidPreferencesUpsertInput,
  type ValidScriptUpsertInput,
} from './schema.ts'

export interface SyncUsageSummary {
  usedMatches: number
  quotaMatches: number
  usedScripts: number
  quotaScripts: number
  trashMatches: number
  trashScripts: number
}

export interface SyncMatchEnvelope {
  clientId: string
  version: number
  serverUpdatedAt: string
  deletedAt: string | null
  match: Record<string, unknown> | null
  scriptHash?: string
}

export interface SyncScriptEnvelope {
  clientId: string
  version: number
  serverUpdatedAt: string
  deletedAt: string | null
  script: Record<string, unknown> | null
}

export interface SyncPreferencesEnvelope {
  version: number
  serverUpdatedAt: string
  preferences: Record<string, unknown>
}

export interface SyncBootstrapOptions {
  dedupeScripts?: boolean
}

export interface SyncBootstrapPayload {
  incremental: boolean
  hasCloudData: boolean
  cursor: string
  serverTime: string
  trashCount: number
  usage: SyncUsageSummary
  matches: SyncMatchEnvelope[]
  scripts: SyncScriptEnvelope[]
  preferences: SyncPreferencesEnvelope | null
  scriptSnapshots?: Record<string, Record<string, unknown>>
}

export interface SyncSnapshotMeta {
  id: string
  matchVersion: number
  title: string | null
  scriptName: string
  playerCount: number
  eventCount: number
  reason: SnapshotReason
  createdAt: string
}

export interface SyncTrashItem {
  kind: SyncTrashKind
  clientId: string
  version: number
  title: string
  subtitle: string | null
  playerCount?: number
  eventCount?: number
  deletedAt: string
  expiresAt: string
}

export type SyncUpsertMatchResult =
  | {
      ok: true
      clientId: string
      version: number
      serverUpdatedAt: string
      created: boolean
      deduped: boolean
      usage: SyncUsageSummary
    }
  | {
      ok: false
      status: 409
      code: 'VERSION_CONFLICT'
      error: string
      serverVersion: number
      serverUpdatedAt: string
      deletedAt: string | null
      serverMatch: Record<string, unknown>
    }
  | {
      ok: false
      status: 403
      code: 'QUOTA_EXCEEDED'
      error: string
    }

export type SyncUpsertScriptResult =
  | {
      ok: true
      clientId: string
      version: number
      serverUpdatedAt: string
      created: boolean
      deduped: boolean
      usage: SyncUsageSummary
    }
  | {
      ok: false
      status: 409
      code: 'VERSION_CONFLICT'
      error: string
      serverVersion: number
      serverUpdatedAt: string
      deletedAt: string | null
      serverScript: Record<string, unknown>
    }
  | {
      ok: false
      status: 403
      code: 'QUOTA_EXCEEDED'
      error: string
    }

export type SyncUpsertPreferencesResult =
  | {
      ok: true
      version: number
      serverUpdatedAt: string
      deduped: boolean
    }
  | {
      ok: false
      status: 409
      code: 'VERSION_CONFLICT'
      error: string
      serverVersion: number
      serverUpdatedAt: string
      serverPreferences: Record<string, unknown>
    }

export type SyncRestoreTrashResult =
  | {
      ok: true
      kind: SyncTrashKind
      clientId: string
      version: number
      serverUpdatedAt: string
      item: Record<string, unknown>
      usage: SyncUsageSummary
    }
  | { ok: false; status: 404 | 403; code?: 'QUOTA_EXCEEDED'; error: string }

export type SyncRestoreSnapshotResult =
  | {
      ok: true
      clientId: string
      version: number
      serverUpdatedAt: string
      match: Record<string, unknown>
      snapshots: SyncSnapshotMeta[]
    }
  | { ok: false; status: 404; error: string }

interface MatchRow {
  id: string
  user_id: string
  client_id: string
  version: number
  title: string | null
  script_name: string
  script_version: string | null
  script_hash: string
  player_count: number
  event_count: number
  winner: string | null
  is_sample: number
  visibility: string
  body_json: string
  client_created_at: string
  client_updated_at: string
  server_updated_at: string
  deleted_at: string | null
  snapshot_json?: string
}

interface ScriptRow {
  id: string
  user_id: string
  client_id: string
  version: number
  name: string
  script_version: string | null
  content_hash: string | null
  snapshot_hash: string
  pinned: number
  visibility: string
  custom_role_actions_json: string | null
  raw_json: string | null
  last_used_at: string | null
  client_created_at: string
  client_updated_at: string
  server_updated_at: string
  deleted_at: string | null
  snapshot_json?: string
}

interface PreferencesRow {
  user_id: string
  version: number
  app_settings_json: string | null
  custom_awards_json: string | null
  player_aliases_json: string | null
  official_role_actions_json: string | null
  updated_at: string
}

interface SnapshotRow {
  id: string
  match_row_id: string
  user_id: string
  match_version: number
  script_hash: string
  title: string | null
  script_name: string
  player_count: number
  event_count: number
  body_json: string
  reason: string
  created_at: string
  snapshot_json?: string
}

export interface CloudSyncStore {
  getUsage: (user: Pick<AuthUser, 'id' | 'quotaMatches' | 'quotaScripts'>) => SyncUsageSummary
  getBootstrap: (
    user: AuthUser,
    since?: string | null,
    nowIso?: string,
    options?: SyncBootstrapOptions,
  ) => SyncBootstrapPayload
  upsertMatch: (
    user: AuthUser,
    input: ValidMatchUpsertInput,
    nowIso?: string,
  ) => SyncUpsertMatchResult
  softDeleteMatch: (
    user: AuthUser,
    clientId: string,
    nowIso?: string,
  ) => { ok: true; version: number; serverUpdatedAt: string; deleted: boolean; usage: SyncUsageSummary }
  upsertScript: (
    user: AuthUser,
    input: ValidScriptUpsertInput,
    nowIso?: string,
  ) => SyncUpsertScriptResult
  softDeleteScript: (
    user: AuthUser,
    clientId: string,
    nowIso?: string,
  ) => { ok: true; version: number; serverUpdatedAt: string; deleted: boolean; usage: SyncUsageSummary }
  upsertPreferences: (
    userId: string,
    input: ValidPreferencesUpsertInput,
    nowIso?: string,
  ) => SyncUpsertPreferencesResult
  listTrash: (userId: string) => SyncTrashItem[]
  restoreTrashItem: (
    user: AuthUser,
    kind: SyncTrashKind,
    clientId: string,
    nowIso?: string,
  ) => SyncRestoreTrashResult
  purgeTrashItem: (userId: string, kind: SyncTrashKind, clientId: string) => boolean
  emptyTrash: (userId: string) => { deletedMatches: number; deletedScripts: number }
  listMatchSnapshots: (userId: string, clientId: string) => SyncSnapshotMeta[] | null
  createManualMatchSnapshot: (
    userId: string,
    clientId: string,
    nowIso?: string,
  ) => { ok: true; snapshot: SyncSnapshotMeta; snapshots: SyncSnapshotMeta[] } | { ok: false; status: 404; error: string }
  restoreMatchSnapshot: (
    userId: string,
    clientId: string,
    snapshotId: string,
    nowIso?: string,
  ) => SyncRestoreSnapshotResult
  purgeExpiredTrashAndOrphans: (nowIso?: string) => {
    deletedMatches: number
    deletedScripts: number
    deletedSnapshots: number
  }
}

function mapSnapshotMeta(row: SnapshotRow): SyncSnapshotMeta {
  return {
    id: row.id,
    matchVersion: Number(row.match_version),
    title: row.title,
    scriptName: row.script_name,
    playerCount: Number(row.player_count) || 0,
    eventCount: Number(row.event_count) || 0,
    reason: row.reason as SnapshotReason,
    createdAt: row.created_at,
  }
}

function addDaysIso(iso: string, ms: number): string {
  const base = Date.parse(iso)
  return new Date((Number.isFinite(base) ? base : Date.now()) + ms).toISOString()
}

function maxIso(a: string, b: string | null | undefined): string {
  if (!b) return a
  return b > a ? b : a
}

function runInImmediateTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback error if transaction is already closed
    }
    throw err
  }
}

export interface CloudSyncStoreHooks {
  onMatchFactsChanged?: (matchRowId: string, nowIso: string) => void
  onPublicDataChanged?: () => void
}

/** SQLite repository for Phase 2 cloud sync, snapshot history, and 30-day soft-delete trash. */
export function createCloudSyncStore(
  db: DatabaseSync,
  hooks?: CloudSyncStoreHooks,
): CloudSyncStore {
  const upsertSnapshotStmt = db.prepare(`
    INSERT OR IGNORE INTO script_snapshots (
      content_hash, script_name, script_version, snapshot_json, byte_size, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `)

  const countMatchesUsageStmt = db.prepare(`
    SELECT
      SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS active_cnt,
      SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trash_cnt
    FROM user_matches
    WHERE user_id = ?
  `)
  const countScriptsUsageStmt = db.prepare(`
    SELECT
      SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END) AS active_cnt,
      SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END) AS trash_cnt
    FROM user_scripts
    WHERE user_id = ?
  `)
  const countActiveMatchesStmt = db.prepare(
    'SELECT COUNT(*) AS cnt FROM user_matches WHERE user_id = ? AND deleted_at IS NULL',
  )
  const countActiveScriptsStmt = db.prepare(
    'SELECT COUNT(*) AS cnt FROM user_scripts WHERE user_id = ? AND deleted_at IS NULL',
  )

  const findMatchStmt = db.prepare(`
    SELECT m.*, s.snapshot_json
    FROM user_matches m
    JOIN script_snapshots s ON s.content_hash = m.script_hash
    WHERE m.user_id = ? AND m.client_id = ?
  `)

  const findScriptStmt = db.prepare(`
    SELECT sc.*, s.snapshot_json
    FROM user_scripts sc
    JOIN script_snapshots s ON s.content_hash = sc.snapshot_hash
    WHERE sc.user_id = ? AND sc.client_id = ?
  `)

  const findPrefsStmt = db.prepare('SELECT * FROM user_preferences WHERE user_id = ?')

  const latestSnapStmt = db.prepare(`
    SELECT id, match_row_id, user_id, match_version, script_hash, title, script_name,
           player_count, event_count, body_json, reason, created_at
    FROM match_snapshots
    WHERE match_row_id = ?
    ORDER BY created_at DESC, rowid DESC
    LIMIT 1
  `)

  const insertMatchSnapStmt = db.prepare(`
    INSERT INTO match_snapshots (
      id, match_row_id, user_id, match_version, script_hash, title, script_name,
      player_count, event_count, body_json, reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const listMatchSnapsStmt = db.prepare(`
    SELECT id, match_row_id, user_id, match_version, script_hash, title, script_name,
           player_count, event_count, body_json, reason, created_at
    FROM match_snapshots
    WHERE match_row_id = ?
    ORDER BY created_at DESC, rowid DESC
    LIMIT ?
  `)

  const pruneMatchSnapsStmt = db.prepare(`
    DELETE FROM match_snapshots
    WHERE match_row_id = ?
      AND id NOT IN (
        SELECT id FROM match_snapshots
        WHERE match_row_id = ?
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?
      )
  `)

  const gcOrphanScriptSnapshotsStmt = db.prepare(`
    DELETE FROM script_snapshots
    WHERE NOT EXISTS (SELECT 1 FROM user_matches m WHERE m.script_hash = script_snapshots.content_hash)
      AND NOT EXISTS (SELECT 1 FROM match_snapshots ms WHERE ms.script_hash = script_snapshots.content_hash)
      AND NOT EXISTS (SELECT 1 FROM user_scripts sc WHERE sc.snapshot_hash = script_snapshots.content_hash)
      AND NOT EXISTS (SELECT 1 FROM shares s WHERE s.script_hash = script_snapshots.content_hash)
  `)

  function ensureSnapshot(snapshot: SnapshotDigest, nowIso: string): void {
    upsertSnapshotStmt.run(
      snapshot.hash,
      snapshot.name,
      snapshot.version,
      snapshot.json,
      snapshot.byteSize,
      nowIso,
    )
  }

  function getUsage(user: Pick<AuthUser, 'id' | 'quotaMatches' | 'quotaScripts'>): SyncUsageSummary {
    const matchUsage = countMatchesUsageStmt.get(user.id) as
      | { active_cnt: number | null; trash_cnt: number | null }
      | undefined
    const scriptUsage = countScriptsUsageStmt.get(user.id) as
      | { active_cnt: number | null; trash_cnt: number | null }
      | undefined
    return {
      usedMatches: Number(matchUsage?.active_cnt) || 0,
      quotaMatches: user.quotaMatches,
      usedScripts: Number(scriptUsage?.active_cnt) || 0,
      quotaScripts: user.quotaScripts,
      trashMatches: Number(matchUsage?.trash_cnt) || 0,
      trashScripts: Number(scriptUsage?.trash_cnt) || 0,
    }
  }

  function recordMatchSnapshot(
    existing: MatchRow,
    reason: SnapshotReason,
    nowIso: string,
  ): SyncSnapshotMeta {
    const id = crypto.randomUUID()
    insertMatchSnapStmt.run(
      id,
      existing.id,
      existing.user_id,
      existing.version,
      existing.script_hash,
      existing.title,
      existing.script_name,
      existing.player_count,
      existing.event_count,
      existing.body_json,
      reason,
      nowIso,
    )
    pruneMatchSnapsStmt.run(existing.id, existing.id, MAX_MATCH_SNAPSHOTS)
    return {
      id,
      matchVersion: Number(existing.version),
      title: existing.title,
      scriptName: existing.script_name,
      playerCount: Number(existing.player_count) || 0,
      eventCount: Number(existing.event_count) || 0,
      reason,
      createdAt: nowIso,
    }
  }

  function shouldCreateAutoSnapshot(
    existing: MatchRow,
    incomingEventCount: number,
    incomingPlayerCount: number,
    nowIso: string,
  ): boolean {
    const latest = latestSnapStmt.get(existing.id) as SnapshotRow | undefined
    if (!latest) return true
    const nowMs = Date.parse(nowIso)
    const latestMs = Date.parse(latest.created_at)
    if (Number.isFinite(nowMs) && Number.isFinite(latestMs)) {
      if (nowMs - latestMs >= AUTO_SNAPSHOT_MIN_GAP_MS) return true
    }
    if (Math.abs(incomingEventCount - Number(latest.event_count)) >= AUTO_SNAPSHOT_EVENT_DELTA) {
      return true
    }
    if (incomingPlayerCount !== Number(latest.player_count)) return true
    return false
  }

  return {
    getUsage,

    getBootstrap(user, since, nowIso = new Date().toISOString(), options) {
      const incremental = Boolean(since && since.trim().length > 0)
      const cleanSince = incremental ? since!.trim() : ''
      const dedupeScripts = Boolean(options?.dedupeScripts)

      const matchRows = (
        incremental
          ? db
              .prepare(`
                SELECT m.*, s.snapshot_json
                FROM user_matches m
                JOIN script_snapshots s ON s.content_hash = m.script_hash
                WHERE m.user_id = ? AND m.server_updated_at > ?
                ORDER BY m.server_updated_at ASC
              `)
              .all(user.id, cleanSince)
          : db
              .prepare(`
                SELECT m.*, s.snapshot_json
                FROM user_matches m
                JOIN script_snapshots s ON s.content_hash = m.script_hash
                WHERE m.user_id = ? AND m.deleted_at IS NULL
                ORDER BY m.client_updated_at DESC
              `)
              .all(user.id)
      ) as unknown as MatchRow[]

      const scriptRows = (
        incremental
          ? db
              .prepare(`
                SELECT sc.*, s.snapshot_json
                FROM user_scripts sc
                JOIN script_snapshots s ON s.content_hash = sc.snapshot_hash
                WHERE sc.user_id = ? AND sc.server_updated_at > ?
                ORDER BY sc.server_updated_at ASC
              `)
              .all(user.id, cleanSince)
          : db
              .prepare(`
                SELECT sc.*, s.snapshot_json
                FROM user_scripts sc
                JOIN script_snapshots s ON s.content_hash = sc.snapshot_hash
                WHERE sc.user_id = ? AND sc.deleted_at IS NULL
                ORDER BY sc.client_updated_at DESC
              `)
              .all(user.id)
      ) as unknown as ScriptRow[]

      const prefsRow = findPrefsStmt.get(user.id) as PreferencesRow | undefined
      const includePrefs = Boolean(
        prefsRow && (!incremental || prefsRow.updated_at > cleanSince),
      )

      let cursor = incremental ? cleanSince : nowIso
      if (!incremental) {
        cursor = nowIso
      }
      for (const row of matchRows) {
        cursor = maxIso(cursor, row.server_updated_at)
      }
      for (const row of scriptRows) {
        cursor = maxIso(cursor, row.server_updated_at)
      }
      if (includePrefs && prefsRow) {
        cursor = maxIso(cursor, prefsRow.updated_at)
      }

      const usage = getUsage(user)
      const hasCloudData =
        usage.usedMatches > 0 ||
        usage.usedScripts > 0 ||
        Boolean(prefsRow)

      const scriptSnapshots: Record<string, Record<string, unknown>> | undefined =
        dedupeScripts ? {} : undefined

      const matches: SyncMatchEnvelope[] = matchRows.map((row) => {
        if (row.deleted_at !== null || !row.snapshot_json) {
          return {
            clientId: row.client_id,
            version: Number(row.version),
            serverUpdatedAt: row.server_updated_at,
            deletedAt: row.deleted_at,
            match: null,
          }
        }
        if (dedupeScripts && scriptSnapshots) {
          if (!Object.prototype.hasOwnProperty.call(scriptSnapshots, row.script_hash)) {
            scriptSnapshots[row.script_hash] = JSON.parse(
              row.snapshot_json,
            ) as Record<string, unknown>
          }
          return {
            clientId: row.client_id,
            version: Number(row.version),
            serverUpdatedAt: row.server_updated_at,
            deletedAt: row.deleted_at,
            scriptHash: row.script_hash,
            match: hydrateMatchBodyOnly(row.body_json),
          }
        }
        return {
          clientId: row.client_id,
          version: Number(row.version),
          serverUpdatedAt: row.server_updated_at,
          deletedAt: row.deleted_at,
          match: hydrateMatch(row.body_json, row.snapshot_json),
        }
      })

      return {
        incremental,
        hasCloudData,
        cursor,
        serverTime: nowIso,
        trashCount: usage.trashMatches + usage.trashScripts,
        usage,
        matches,
        scripts: scriptRows.map((row) => ({
          clientId: row.client_id,
          version: Number(row.version),
          serverUpdatedAt: row.server_updated_at,
          deletedAt: row.deleted_at,
          script:
            row.deleted_at === null && row.snapshot_json
              ? hydrateScript(row, row.snapshot_json)
              : null,
        })),
        preferences:
          includePrefs && prefsRow
            ? {
                version: Number(prefsRow.version),
                serverUpdatedAt: prefsRow.updated_at,
                preferences: hydratePreferencesPayload(prefsRow),
              }
            : null,
        ...(scriptSnapshots ? { scriptSnapshots } : {}),
      }
    },

    upsertMatch(user, input, nowIso = new Date().toISOString()) {
      const result = runInImmediateTx(db, (): SyncUpsertMatchResult => {
        ensureSnapshot(input.snapshot, nowIso)
        const existing = findMatchStmt.get(user.id, input.clientId) as MatchRow | undefined

        if (!existing) {
          const activeCount = Number(
            (countActiveMatchesStmt.get(user.id) as { cnt: number }).cnt,
          )
          if (activeCount >= user.quotaMatches) {
            return {
              ok: false,
              status: 403,
              code: 'QUOTA_EXCEEDED',
              error: `云端对局数量已达上限（${user.quotaMatches} 局）`,
            }
          }
          const id = crypto.randomUUID()
          const userOptRow = db
            .prepare('SELECT stats_opt_in FROM users WHERE id = ?')
            .get(user.id) as { stats_opt_in?: number } | undefined
          const initialGlobalStats = userOptRow?.stats_opt_in === 1 ? 1 : 0
          db.prepare(`
            INSERT INTO user_matches (
              id, user_id, client_id, version, title, script_name, script_version,
              script_hash, player_count, event_count, winner, is_sample, visibility,
              include_in_global_stats, body_json, client_created_at, client_updated_at,
              server_updated_at, deleted_at
            ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'private', ?, ?, ?, ?, ?, NULL)
          `).run(
            id,
            user.id,
            input.clientId,
            input.title,
            input.scriptName,
            input.scriptVersion,
            input.snapshot.hash,
            input.playerCount,
            input.eventCount,
            input.winner,
            input.isSample ? 1 : 0,
            initialGlobalStats,
            input.bodyJson,
            input.clientCreatedAt,
            input.clientUpdatedAt,
            nowIso,
          )
          hooks?.onMatchFactsChanged?.(id, nowIso)
          return {
            ok: true,
            clientId: input.clientId,
            version: 1,
            serverUpdatedAt: nowIso,
            created: true,
            deduped: false,
            usage: getUsage(user),
          }
        }

        if (
          existing.deleted_at === null &&
          existing.body_json === input.bodyJson &&
          existing.script_hash === input.snapshot.hash
        ) {
          return {
            ok: true,
            clientId: input.clientId,
            version: Number(existing.version),
            serverUpdatedAt: existing.server_updated_at,
            created: false,
            deduped: true,
            usage: getUsage(user),
          }
        }

        if (!input.force && input.baseVersion !== Number(existing.version)) {
          return {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            error: '云端版本已在其他设备更新，请先选择合并方式',
            serverVersion: Number(existing.version),
            serverUpdatedAt: existing.server_updated_at,
            deletedAt: existing.deleted_at,
            serverMatch: hydrateMatch(existing.body_json, existing.snapshot_json!),
          }
        }

        if (existing.deleted_at !== null) {
          const activeCount = Number(
            (countActiveMatchesStmt.get(user.id) as { cnt: number }).cnt,
          )
          if (activeCount >= user.quotaMatches) {
            return {
              ok: false,
              status: 403,
              code: 'QUOTA_EXCEEDED',
              error: `云端对局数量已达上限（${user.quotaMatches} 局）`,
            }
          }
        }

        if (existing.deleted_at === null) {
          if (input.force) {
            recordMatchSnapshot(existing, 'pre_overwrite', nowIso)
          } else if (input.snapshotReason === 'manual') {
            recordMatchSnapshot(existing, 'manual', nowIso)
          } else if (
            shouldCreateAutoSnapshot(existing, input.eventCount, input.playerCount, nowIso)
          ) {
            recordMatchSnapshot(existing, 'auto', nowIso)
          }
        }

        const nextVersion = Number(existing.version) + 1
        db.prepare(`
          UPDATE user_matches
          SET version = ?, title = ?, script_name = ?, script_version = ?,
              script_hash = ?, player_count = ?, event_count = ?, winner = ?,
              is_sample = ?, body_json = ?, client_updated_at = ?,
              server_updated_at = ?, deleted_at = NULL
          WHERE id = ?
        `).run(
          nextVersion,
          input.title,
          input.scriptName,
          input.scriptVersion,
          input.snapshot.hash,
          input.playerCount,
          input.eventCount,
          input.winner,
          input.isSample ? 1 : 0,
          input.bodyJson,
          input.clientUpdatedAt,
          nowIso,
          existing.id,
        )
        hooks?.onMatchFactsChanged?.(existing.id, nowIso)

        return {
          ok: true,
          clientId: input.clientId,
          version: nextVersion,
          serverUpdatedAt: nowIso,
          created: false,
          deduped: false,
          usage: getUsage(user),
        }
      })
      if (result.ok && !result.deduped) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },

    softDeleteMatch(user, clientId, nowIso = new Date().toISOString()) {
      const result = runInImmediateTx(
        db,
        (): {
          ok: true
          version: number
          serverUpdatedAt: string
          deleted: boolean
          usage: SyncUsageSummary
        } => {
        const existing = findMatchStmt.get(user.id, clientId) as MatchRow | undefined
        if (!existing) {
          return {
            ok: true,
            version: 0,
            serverUpdatedAt: nowIso,
            deleted: false,
            usage: getUsage(user),
          }
        }
        if (existing.deleted_at !== null) {
          return {
            ok: true,
            version: Number(existing.version),
            serverUpdatedAt: existing.server_updated_at,
            deleted: false,
            usage: getUsage(user),
          }
        }
        const nextVersion = Number(existing.version) + 1
        db.prepare(`
          UPDATE user_matches
          SET version = ?, deleted_at = ?, server_updated_at = ?
          WHERE id = ?
        `).run(nextVersion, nowIso, nowIso, existing.id)
        return {
          ok: true,
          version: nextVersion,
          serverUpdatedAt: nowIso,
          deleted: true,
          usage: getUsage(user),
        }
      })
      if (result.deleted) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },

    upsertScript(user, input, nowIso = new Date().toISOString()) {
      const result = runInImmediateTx(db, (): SyncUpsertScriptResult => {
        ensureSnapshot(input.snapshot, nowIso)
        const existing = findScriptStmt.get(user.id, input.clientId) as ScriptRow | undefined

        if (!existing) {
          const activeCount = Number(
            (countActiveScriptsStmt.get(user.id) as { cnt: number }).cnt,
          )
          if (activeCount >= user.quotaScripts) {
            return {
              ok: false,
              status: 403,
              code: 'QUOTA_EXCEEDED',
              error: `云端剧本数量已达上限（${user.quotaScripts} 套）`,
            }
          }
          const id = crypto.randomUUID()
          db.prepare(`
            INSERT INTO user_scripts (
              id, user_id, client_id, version, name, script_version, content_hash,
              snapshot_hash, pinned, visibility, custom_role_actions_json, raw_json,
              last_used_at, client_created_at, client_updated_at, server_updated_at, deleted_at
            ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 'private', ?, ?, ?, ?, ?, ?, NULL)
          `).run(
            id,
            user.id,
            input.clientId,
            input.name,
            input.scriptVersion,
            input.contentHash,
            input.snapshot.hash,
            input.pinned ? 1 : 0,
            input.customRoleActionsJson,
            input.rawJson,
            input.lastUsedAt,
            input.clientCreatedAt,
            input.clientUpdatedAt,
            nowIso,
          )
          return {
            ok: true,
            clientId: input.clientId,
            version: 1,
            serverUpdatedAt: nowIso,
            created: true,
            deduped: false,
            usage: getUsage(user),
          }
        }

        const isIdentical =
          existing.deleted_at === null &&
          existing.name === input.name &&
          existing.script_version === input.scriptVersion &&
          existing.content_hash === input.contentHash &&
          existing.snapshot_hash === input.snapshot.hash &&
          existing.pinned === (input.pinned ? 1 : 0) &&
          existing.custom_role_actions_json === input.customRoleActionsJson &&
          existing.raw_json === input.rawJson &&
          existing.last_used_at === input.lastUsedAt

        if (isIdentical) {
          return {
            ok: true,
            clientId: input.clientId,
            version: Number(existing.version),
            serverUpdatedAt: existing.server_updated_at,
            created: false,
            deduped: true,
            usage: getUsage(user),
          }
        }

        if (!input.force && input.baseVersion !== Number(existing.version)) {
          return {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            error: '云端剧本已在其他设备更新，请先选择合并方式',
            serverVersion: Number(existing.version),
            serverUpdatedAt: existing.server_updated_at,
            deletedAt: existing.deleted_at,
            serverScript: hydrateScript(existing, existing.snapshot_json!),
          }
        }

        if (existing.deleted_at !== null) {
          const activeCount = Number(
            (countActiveScriptsStmt.get(user.id) as { cnt: number }).cnt,
          )
          if (activeCount >= user.quotaScripts) {
            return {
              ok: false,
              status: 403,
              code: 'QUOTA_EXCEEDED',
              error: `云端剧本数量已达上限（${user.quotaScripts} 套）`,
            }
          }
        }

        const nextVersion = Number(existing.version) + 1
        db.prepare(`
          UPDATE user_scripts
          SET version = ?, name = ?, script_version = ?, content_hash = ?,
              snapshot_hash = ?, pinned = ?, custom_role_actions_json = ?,
              raw_json = ?, last_used_at = ?, client_updated_at = ?,
              server_updated_at = ?, deleted_at = NULL
          WHERE id = ?
        `).run(
          nextVersion,
          input.name,
          input.scriptVersion,
          input.contentHash,
          input.snapshot.hash,
          input.pinned ? 1 : 0,
          input.customRoleActionsJson,
          input.rawJson,
          input.lastUsedAt,
          input.clientUpdatedAt,
          nowIso,
          existing.id,
        )

        return {
          ok: true,
          clientId: input.clientId,
          version: nextVersion,
          serverUpdatedAt: nowIso,
          created: false,
          deduped: false,
          usage: getUsage(user),
        }
      })
      if (result.ok && !result.deduped) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },

    softDeleteScript(user, clientId, nowIso = new Date().toISOString()) {
      const result = runInImmediateTx(
        db,
        (): {
          ok: true
          version: number
          serverUpdatedAt: string
          deleted: boolean
          usage: SyncUsageSummary
        } => {
        const existing = findScriptStmt.get(user.id, clientId) as ScriptRow | undefined
        if (!existing) {
          return {
            ok: true,
            version: 0,
            serverUpdatedAt: nowIso,
            deleted: false,
            usage: getUsage(user),
          }
        }
        if (existing.deleted_at !== null) {
          return {
            ok: true,
            version: Number(existing.version),
            serverUpdatedAt: existing.server_updated_at,
            deleted: false,
            usage: getUsage(user),
          }
        }
        const nextVersion = Number(existing.version) + 1
        db.prepare(`
          UPDATE user_scripts
          SET version = ?, deleted_at = ?, server_updated_at = ?
          WHERE id = ?
        `).run(nextVersion, nowIso, nowIso, existing.id)
        return {
          ok: true,
          version: nextVersion,
          serverUpdatedAt: nowIso,
          deleted: true,
          usage: getUsage(user),
        }
      })
      if (result.deleted) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },

    upsertPreferences(userId, input, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const existing = findPrefsStmt.get(userId) as PreferencesRow | undefined
        if (!existing) {
          db.prepare(`
            INSERT INTO user_preferences (
              user_id, version, app_settings_json, custom_awards_json,
              player_aliases_json, official_role_actions_json, updated_at
            ) VALUES (?, 1, ?, ?, ?, ?, ?)
          `).run(
            userId,
            input.appSettingsJson,
            input.customAwardsJson,
            input.playerAliasesJson,
            input.officialRoleActionsJson,
            nowIso,
          )
          return { ok: true, version: 1, serverUpdatedAt: nowIso, deduped: false }
        }

        const isIdentical =
          existing.app_settings_json === input.appSettingsJson &&
          existing.custom_awards_json === input.customAwardsJson &&
          existing.player_aliases_json === input.playerAliasesJson &&
          existing.official_role_actions_json === input.officialRoleActionsJson

        if (isIdentical) {
          return {
            ok: true,
            version: Number(existing.version),
            serverUpdatedAt: existing.updated_at,
            deduped: true,
          }
        }

        if (!input.force && input.baseVersion !== Number(existing.version)) {
          return {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            error: '云端偏好设置已在其他设备更新',
            serverVersion: Number(existing.version),
            serverUpdatedAt: existing.updated_at,
            serverPreferences: hydratePreferencesPayload(existing),
          }
        }

        const nextVersion = Number(existing.version) + 1
        db.prepare(`
          UPDATE user_preferences
          SET version = ?, app_settings_json = ?, custom_awards_json = ?,
              player_aliases_json = ?, official_role_actions_json = ?, updated_at = ?
          WHERE user_id = ?
        `).run(
          nextVersion,
          input.appSettingsJson,
          input.customAwardsJson,
          input.playerAliasesJson,
          input.officialRoleActionsJson,
          nowIso,
          userId,
        )
        return { ok: true, version: nextVersion, serverUpdatedAt: nowIso, deduped: false }
      })
    },

    listTrash(userId) {
      const deletedMatches = db
        .prepare(`
          SELECT client_id, version, title, script_name, script_version,
                 player_count, event_count, deleted_at
          FROM user_matches
          WHERE user_id = ? AND deleted_at IS NOT NULL
          ORDER BY deleted_at DESC
        `)
        .all(userId) as unknown as Array<{
          client_id: string
          version: number
          title: string | null
          script_name: string
          script_version: string | null
          player_count: number
          event_count: number
          deleted_at: string
        }>

      const deletedScripts = db
        .prepare(`
          SELECT client_id, version, name, script_version, deleted_at
          FROM user_scripts
          WHERE user_id = ? AND deleted_at IS NOT NULL
          ORDER BY deleted_at DESC
        `)
        .all(userId) as unknown as Array<{
          client_id: string
          version: number
          name: string
          script_version: string | null
          deleted_at: string
        }>

      const items: SyncTrashItem[] = [
        ...deletedMatches.map((row) => ({
          kind: 'matches' as const,
          clientId: row.client_id,
          version: Number(row.version),
          title: row.title || row.script_name,
          subtitle: row.script_version
            ? `${row.script_name} · ${row.script_version}`
            : row.script_name,
          playerCount: Number(row.player_count) || 0,
          eventCount: Number(row.event_count) || 0,
          deletedAt: row.deleted_at,
          expiresAt: addDaysIso(row.deleted_at, TRASH_RETENTION_MS),
        })),
        ...deletedScripts.map((row) => ({
          kind: 'scripts' as const,
          clientId: row.client_id,
          version: Number(row.version),
          title: row.name,
          subtitle: row.script_version ?? null,
          deletedAt: row.deleted_at,
          expiresAt: addDaysIso(row.deleted_at, TRASH_RETENTION_MS),
        })),
      ]

      return items.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
    },

    restoreTrashItem(user, kind, clientId, nowIso = new Date().toISOString()) {
      const result = runInImmediateTx(db, (): SyncRestoreTrashResult => {
        if (kind === 'matches') {
          const existing = findMatchStmt.get(user.id, clientId) as MatchRow | undefined
          if (!existing || existing.deleted_at === null) {
            return { ok: false, status: 404, error: '回收站中找不到该对局' }
          }
          const activeCount = Number(
            (countActiveMatchesStmt.get(user.id) as { cnt: number }).cnt,
          )
          if (activeCount >= user.quotaMatches) {
            return {
              ok: false,
              status: 403,
              code: 'QUOTA_EXCEEDED',
              error: `云端对局数量已达上限（${user.quotaMatches} 局），无法恢复`,
            }
          }
          const nextVersion = Number(existing.version) + 1
          db.prepare(`
            UPDATE user_matches
            SET version = ?, deleted_at = NULL, server_updated_at = ?
            WHERE id = ?
          `).run(nextVersion, nowIso, existing.id)
          hooks?.onMatchFactsChanged?.(existing.id, nowIso)
          return {
            ok: true,
            kind,
            clientId,
            version: nextVersion,
            serverUpdatedAt: nowIso,
            item: hydrateMatch(existing.body_json, existing.snapshot_json!),
            usage: getUsage(user),
          }
        }

        const existing = findScriptStmt.get(user.id, clientId) as ScriptRow | undefined
        if (!existing || existing.deleted_at === null) {
          return { ok: false, status: 404, error: '回收站中找不到该剧本' }
        }
        const activeCount = Number(
          (countActiveScriptsStmt.get(user.id) as { cnt: number }).cnt,
        )
        if (activeCount >= user.quotaScripts) {
          return {
            ok: false,
            status: 403,
            code: 'QUOTA_EXCEEDED',
            error: `云端剧本数量已达上限（${user.quotaScripts} 套），无法恢复`,
          }
        }
        const nextVersion = Number(existing.version) + 1
        db.prepare(`
          UPDATE user_scripts
          SET version = ?, deleted_at = NULL, server_updated_at = ?
          WHERE id = ?
        `).run(nextVersion, nowIso, existing.id)
        return {
          ok: true,
          kind,
          clientId,
          version: nextVersion,
          serverUpdatedAt: nowIso,
          item: hydrateScript(existing, existing.snapshot_json!),
          usage: getUsage(user),
        }
      })
      if (result.ok) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },

    purgeTrashItem(userId, kind, clientId) {
      return runInImmediateTx(db, () => {
        const info =
          kind === 'matches'
            ? db
                .prepare(
                  'DELETE FROM user_matches WHERE user_id = ? AND client_id = ? AND deleted_at IS NOT NULL',
                )
                .run(userId, clientId)
            : db
                .prepare(
                  'DELETE FROM user_scripts WHERE user_id = ? AND client_id = ? AND deleted_at IS NOT NULL',
                )
                .run(userId, clientId)
        if (Number(info.changes) > 0) {
          gcOrphanScriptSnapshotsStmt.run()
          return true
        }
        return false
      })
    },

    emptyTrash(userId) {
      return runInImmediateTx(db, () => {
        const dm = Number(
          db
            .prepare('DELETE FROM user_matches WHERE user_id = ? AND deleted_at IS NOT NULL')
            .run(userId).changes,
        )
        const ds = Number(
          db
            .prepare('DELETE FROM user_scripts WHERE user_id = ? AND deleted_at IS NOT NULL')
            .run(userId).changes,
        )
        if (dm > 0 || ds > 0) {
          gcOrphanScriptSnapshotsStmt.run()
        }
        return { deletedMatches: dm, deletedScripts: ds }
      })
    },

    listMatchSnapshots(userId, clientId) {
      const existing = findMatchStmt.get(userId, clientId) as MatchRow | undefined
      if (!existing || existing.deleted_at !== null) return null
      const rows = listMatchSnapsStmt.all(
        existing.id,
        MAX_MATCH_SNAPSHOTS,
      ) as unknown as SnapshotRow[]
      return rows.map(mapSnapshotMeta)
    },

    createManualMatchSnapshot(userId, clientId, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const existing = findMatchStmt.get(userId, clientId) as MatchRow | undefined
        if (!existing || existing.deleted_at !== null) {
          return { ok: false, status: 404, error: '云端尚无此对局记录' }
        }
        const snapshot = recordMatchSnapshot(existing, 'manual', nowIso)
        const rows = listMatchSnapsStmt.all(
          existing.id,
          MAX_MATCH_SNAPSHOTS,
        ) as unknown as SnapshotRow[]
        return {
          ok: true,
          snapshot,
          snapshots: rows.map(mapSnapshotMeta),
        }
      })
    },

    restoreMatchSnapshot(userId, clientId, snapshotId, nowIso = new Date().toISOString()) {
      const result = runInImmediateTx(db, (): SyncRestoreSnapshotResult => {
        const existing = findMatchStmt.get(userId, clientId) as MatchRow | undefined
        if (!existing || existing.deleted_at !== null) {
          return { ok: false, status: 404, error: '云端尚无此对局记录' }
        }
        const target = db
          .prepare(`
            SELECT ms.*, s.snapshot_json
            FROM match_snapshots ms
            JOIN script_snapshots s ON s.content_hash = ms.script_hash
            WHERE ms.id = ? AND ms.match_row_id = ? AND ms.user_id = ?
          `)
          .get(snapshotId, existing.id, userId) as SnapshotRow | undefined
        if (!target || !target.snapshot_json) {
          return { ok: false, status: 404, error: '历史版本不存在或已清理' }
        }

        recordMatchSnapshot(existing, 'pre_restore', nowIso)
        const restoredObj = hydrateMatch(target.body_json, target.snapshot_json, nowIso)
        const bodyOnly: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(restoredObj)) {
          if (k === 'script') continue
          bodyOnly[k] = v
        }
        const restoredBodyJson = JSON.stringify(bodyOnly)
        const outcome =
          typeof restoredObj.outcome === 'object' && restoredObj.outcome !== null
            ? (restoredObj.outcome as { winner?: unknown })
            : null
        const winner = typeof outcome?.winner === 'string' ? outcome.winner : null
        const nextVersion = Number(existing.version) + 1

        db.prepare(`
          UPDATE user_matches
          SET version = ?, title = ?, script_name = ?, script_hash = ?,
              player_count = ?, event_count = ?, winner = ?, body_json = ?,
              client_updated_at = ?, server_updated_at = ?
          WHERE id = ?
        `).run(
          nextVersion,
          target.title,
          target.script_name,
          target.script_hash,
          target.player_count,
          target.event_count,
          winner,
          restoredBodyJson,
          nowIso,
          nowIso,
          existing.id,
        )
        hooks?.onMatchFactsChanged?.(existing.id, nowIso)

        const rows = listMatchSnapsStmt.all(
          existing.id,
          MAX_MATCH_SNAPSHOTS,
        ) as unknown as SnapshotRow[]

        return {
          ok: true,
          clientId,
          version: nextVersion,
          serverUpdatedAt: nowIso,
          match: restoredObj,
          snapshots: rows.map(mapSnapshotMeta),
        }
      })
      if (result.ok) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },

    purgeExpiredTrashAndOrphans(nowIso = new Date().toISOString()) {
      const cutoffIso = new Date(Date.parse(nowIso) - TRASH_RETENTION_MS).toISOString()
      const result = runInImmediateTx(db, () => {
        const deletedMatches = Number(
          db
            .prepare(
              'DELETE FROM user_matches WHERE deleted_at IS NOT NULL AND deleted_at <= ?',
            )
            .run(cutoffIso).changes,
        )
        const deletedScripts = Number(
          db
            .prepare(
              'DELETE FROM user_scripts WHERE deleted_at IS NOT NULL AND deleted_at <= ?',
            )
            .run(cutoffIso).changes,
        )
        const deletedSnapshots = Number(gcOrphanScriptSnapshotsStmt.run().changes)
        return { deletedMatches, deletedScripts, deletedSnapshots }
      })
      if (result.deletedMatches > 0 || result.deletedScripts > 0) {
        hooks?.onPublicDataChanged?.()
      }
      return result
    },
  }
}
