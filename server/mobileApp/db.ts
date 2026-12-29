import crypto from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  AppOtaBundleRecord,
  AppPlatform,
  AppReleaseRecord,
  AppReleaseStatus,
  CreateAppReleaseInput,
  CreateOtaBundleInput,
  UpdateAppReleaseInput,
  UpdateOtaBundleInput,
} from './schema.ts'

interface AppReleaseRow {
  id: string
  platform: AppPlatform
  channel: string
  version_name: string
  version_code: number
  min_supported_code: number
  force_update: number
  release_notes: string
  cos_key: string
  sha256: string
  file_size: number
  status: AppReleaseStatus
  published_at: string | null
  created_at: string
  updated_at: string
}

interface AppOtaBundleRow {
  id: string
  platform: AppPlatform
  channel: string
  runtime_version: string
  bundle_version: string
  release_notes: string
  manifest_json: string
  cos_prefix: string
  sha256: string
  status: AppReleaseStatus
  published_at: string | null
  created_at: string
  updated_at: string
}

function mapReleaseRow(row: AppReleaseRow): AppReleaseRecord {
  return {
    id: row.id,
    platform: row.platform,
    channel: row.channel,
    versionName: row.version_name,
    versionCode: Number(row.version_code),
    minSupportedCode: Number(row.min_supported_code),
    forceUpdate: Number(row.force_update) === 1,
    releaseNotes: row.release_notes,
    cosKey: row.cos_key,
    sha256: row.sha256,
    fileSize: Number(row.file_size),
    status: row.status,
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapOtaBundleRow(row: AppOtaBundleRow): AppOtaBundleRecord {
  return {
    id: row.id,
    platform: row.platform,
    channel: row.channel,
    runtimeVersion: row.runtime_version,
    bundleVersion: row.bundle_version,
    releaseNotes: row.release_notes,
    manifestJson: row.manifest_json,
    cosPrefix: row.cos_prefix,
    sha256: row.sha256,
    status: row.status,
    publishedAt: row.published_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export interface MobileAppStore {
  listReleases: (filter?: {
    platform?: AppPlatform
    channel?: string
    status?: AppReleaseStatus
  }) => AppReleaseRecord[]
  getReleaseById: (id: string) => AppReleaseRecord | null
  getLatestPublishedRelease: (
    platform: AppPlatform,
    channel: string,
  ) => AppReleaseRecord | null
  createRelease: (input: CreateAppReleaseInput, nowIso?: string) => AppReleaseRecord
  updateRelease: (
    id: string,
    patch: UpdateAppReleaseInput,
    nowIso?: string,
  ) => AppReleaseRecord | null
  deleteRelease: (id: string) => boolean

  listOtaBundles: (filter?: {
    platform?: AppPlatform
    channel?: string
    runtimeVersion?: string
    status?: AppReleaseStatus
  }) => AppOtaBundleRecord[]
  getOtaBundleById: (id: string) => AppOtaBundleRecord | null
  getLatestPublishedOtaBundle: (
    platform: AppPlatform,
    channel: string,
    runtimeVersion: string,
  ) => AppOtaBundleRecord | null
  createOtaBundle: (input: CreateOtaBundleInput, nowIso?: string) => AppOtaBundleRecord
  updateOtaBundle: (
    id: string,
    patch: UpdateOtaBundleInput,
    nowIso?: string,
  ) => AppOtaBundleRecord | null
  deleteOtaBundle: (id: string) => boolean
}

/** Create SQLite data store for native app releases and Expo OTA bundles. */
export function createMobileAppStore(db: DatabaseSync): MobileAppStore {
  return {
    listReleases(filter) {
      const clauses: string[] = []
      const params: string[] = []
      if (filter?.platform) {
        clauses.push('platform = ?')
        params.push(filter.platform)
      }
      if (filter?.channel) {
        clauses.push('channel = ?')
        params.push(filter.channel)
      }
      if (filter?.status) {
        clauses.push('status = ?')
        params.push(filter.status)
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      const rows = db
        .prepare(
          `SELECT * FROM app_releases ${where} ORDER BY version_code DESC, created_at DESC`,
        )
        .all(...params) as unknown as AppReleaseRow[]
      return rows.map(mapReleaseRow)
    },

    getReleaseById(id) {
      const row = db
        .prepare('SELECT * FROM app_releases WHERE id = ?')
        .get(id) as unknown as AppReleaseRow | undefined
      return row ? mapReleaseRow(row) : null
    },

    getLatestPublishedRelease(platform, channel) {
      const row = db
        .prepare(
          `SELECT * FROM app_releases
           WHERE platform = ? AND channel = ? AND status = 'published'
           ORDER BY version_code DESC, published_at DESC, created_at DESC
           LIMIT 1`,
        )
        .get(platform, channel) as unknown as AppReleaseRow | undefined
      return row ? mapReleaseRow(row) : null
    },

    createRelease(input, nowIso = new Date().toISOString()) {
      const id = crypto.randomUUID()
      const publishedAt = input.status === 'published' ? nowIso : null
      db.prepare(
        `INSERT INTO app_releases (
          id, platform, channel, version_name, version_code, min_supported_code,
          force_update, release_notes, cos_key, sha256, file_size,
          status, published_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.platform,
        input.channel,
        input.versionName,
        input.versionCode,
        input.minSupportedCode,
        input.forceUpdate ? 1 : 0,
        input.releaseNotes,
        input.cosKey,
        input.sha256,
        input.fileSize,
        input.status,
        publishedAt,
        nowIso,
        nowIso,
      )
      return this.getReleaseById(id)!
    },

    updateRelease(id, patch, nowIso = new Date().toISOString()) {
      const existing = this.getReleaseById(id)
      if (!existing) return null
      const nextStatus = patch.status ?? existing.status
      const nextPublishedAt =
        nextStatus === 'published' && !existing.publishedAt
          ? nowIso
          : existing.publishedAt

      db.prepare(
        `UPDATE app_releases
         SET platform = ?,
             channel = ?,
             version_name = ?,
             version_code = ?,
             min_supported_code = ?,
             force_update = ?,
             release_notes = ?,
             cos_key = ?,
             sha256 = ?,
             file_size = ?,
             status = ?,
             published_at = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        patch.platform ?? existing.platform,
        patch.channel ?? existing.channel,
        patch.versionName ?? existing.versionName,
        patch.versionCode ?? existing.versionCode,
        patch.minSupportedCode ?? existing.minSupportedCode,
        (patch.forceUpdate ?? existing.forceUpdate) ? 1 : 0,
        patch.releaseNotes ?? existing.releaseNotes,
        patch.cosKey ?? existing.cosKey,
        patch.sha256 ?? existing.sha256,
        patch.fileSize ?? existing.fileSize,
        nextStatus,
        nextPublishedAt,
        nowIso,
        id,
      )
      return this.getReleaseById(id)
    },

    deleteRelease(id) {
      const result = db.prepare('DELETE FROM app_releases WHERE id = ?').run(id)
      return Number(result.changes) > 0
    },

    listOtaBundles(filter) {
      const clauses: string[] = []
      const params: string[] = []
      if (filter?.platform) {
        clauses.push('platform = ?')
        params.push(filter.platform)
      }
      if (filter?.channel) {
        clauses.push('channel = ?')
        params.push(filter.channel)
      }
      if (filter?.runtimeVersion) {
        clauses.push('runtime_version = ?')
        params.push(filter.runtimeVersion)
      }
      if (filter?.status) {
        clauses.push('status = ?')
        params.push(filter.status)
      }
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      const rows = db
        .prepare(
          `SELECT * FROM app_ota_bundles ${where} ORDER BY published_at DESC, created_at DESC`,
        )
        .all(...params) as unknown as AppOtaBundleRow[]
      return rows.map(mapOtaBundleRow)
    },

    getOtaBundleById(id) {
      const row = db
        .prepare('SELECT * FROM app_ota_bundles WHERE id = ?')
        .get(id) as unknown as AppOtaBundleRow | undefined
      return row ? mapOtaBundleRow(row) : null
    },

    getLatestPublishedOtaBundle(platform, channel, runtimeVersion) {
      const row = db
        .prepare(
          `SELECT * FROM app_ota_bundles
           WHERE platform = ? AND channel = ? AND runtime_version = ? AND status = 'published'
           ORDER BY published_at DESC, created_at DESC
           LIMIT 1`,
        )
        .get(platform, channel, runtimeVersion) as unknown as AppOtaBundleRow | undefined
      return row ? mapOtaBundleRow(row) : null
    },

    createOtaBundle(input, nowIso = new Date().toISOString()) {
      const id = crypto.randomUUID()
      const publishedAt = input.status === 'published' ? nowIso : null
      db.prepare(
        `INSERT INTO app_ota_bundles (
          id, platform, channel, runtime_version, bundle_version,
          release_notes, manifest_json, cos_prefix, sha256,
          status, published_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.platform,
        input.channel,
        input.runtimeVersion,
        input.bundleVersion,
        input.releaseNotes,
        input.manifestJson,
        input.cosPrefix,
        input.sha256,
        input.status,
        publishedAt,
        nowIso,
        nowIso,
      )
      return this.getOtaBundleById(id)!
    },

    updateOtaBundle(id, patch, nowIso = new Date().toISOString()) {
      const existing = this.getOtaBundleById(id)
      if (!existing) return null
      const nextStatus = patch.status ?? existing.status
      const nextPublishedAt =
        nextStatus === 'published' && !existing.publishedAt
          ? nowIso
          : existing.publishedAt

      db.prepare(
        `UPDATE app_ota_bundles
         SET platform = ?,
             channel = ?,
             runtime_version = ?,
             bundle_version = ?,
             release_notes = ?,
             manifest_json = ?,
             cos_prefix = ?,
             sha256 = ?,
             status = ?,
             published_at = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        patch.platform ?? existing.platform,
        patch.channel ?? existing.channel,
        patch.runtimeVersion ?? existing.runtimeVersion,
        patch.bundleVersion ?? existing.bundleVersion,
        patch.releaseNotes ?? existing.releaseNotes,
        patch.manifestJson ?? existing.manifestJson,
        patch.cosPrefix ?? existing.cosPrefix,
        patch.sha256 ?? existing.sha256,
        nextStatus,
        nextPublishedAt,
        nowIso,
        id,
      )
      return this.getOtaBundleById(id)
    },

    deleteOtaBundle(id) {
      const result = db.prepare('DELETE FROM app_ota_bundles WHERE id = ?').run(id)
      return Number(result.changes) > 0
    },
  }
}
