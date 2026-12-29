import crypto from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import {
  generateMakerSlug,
  type MakerCommunityScriptDetail,
  type MakerCommunityScriptItem,
  type MakerDifficulty,
  type MakerInteractionKind,
  type MakerRolePackItem,
  type MakerRoleSet,
  type MakerScriptStatus,
  type ValidCommunityScriptInput,
  type ValidRolePackInput,
  type ValidRolePackPatch,
} from './schema.ts'

interface CommunityScriptRow {
  id: string
  slug: string
  user_id: string
  author_handle?: string
  author_display_name?: string
  title: string
  subtitle: string
  author_name: string
  summary: string
  role_set: string
  player_count_label: string
  difficulty: string
  tags_json: string
  role_count: number
  script_json: string
  design_json: string
  cover_filename: string | null
  view_count: number
  like_count: number
  bookmark_count: number
  is_pinned: number
  status: string
  created_at: string
  updated_at: string
  viewer_liked?: number
  viewer_bookmarked?: number
}

interface RolePackRow {
  id: string
  slug: string
  name: string
  description: string
  roles_json: string
  role_count: number
  enabled: number
  sort_order: number
  created_at: string
  updated_at: string
}

function parseTagsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

function mapScriptItem(row: CommunityScriptRow): MakerCommunityScriptItem {
  return {
    id: row.id,
    slug: row.slug,
    userId: row.user_id,
    authorHandle: row.author_handle ?? '',
    authorDisplayName: row.author_display_name ?? row.author_name ?? '',
    title: row.title,
    subtitle: row.subtitle,
    authorName: row.author_name,
    summary: row.summary,
    roleSet: row.role_set as MakerRoleSet,
    playerCountLabel: row.player_count_label,
    difficulty: row.difficulty as MakerDifficulty,
    tags: parseTagsJson(row.tags_json),
    roleCount: row.role_count,
    coverUrl: row.cover_filename ? `/api/maker/covers/${row.cover_filename}` : null,
    coverFilename: row.cover_filename,
    viewCount: row.view_count,
    likeCount: row.like_count,
    bookmarkCount: row.bookmark_count,
    isPinned: row.is_pinned === 1,
    status: row.status as MakerScriptStatus,
    viewerLiked: row.viewer_liked !== undefined ? row.viewer_liked === 1 : undefined,
    viewerBookmarked: row.viewer_bookmarked !== undefined ? row.viewer_bookmarked === 1 : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapScriptDetail(row: CommunityScriptRow): MakerCommunityScriptDetail {
  return {
    ...mapScriptItem(row),
    scriptJson: row.script_json,
    designJson: row.design_json,
  }
}

function mapRolePack(row: RolePackRow, includeRoles: boolean): MakerRolePackItem {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    ...(includeRoles ? { rolesJson: row.roles_json } : {}),
    roleCount: row.role_count,
    enabled: row.enabled === 1,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export interface ListCommunityScriptsOptions {
  viewerUserId?: string | null
  search?: string
  roleSet?: string
  difficulty?: string
  scope?: 'all' | 'mine' | 'bookmarked'
  sort?: 'latest' | 'popular' | 'bookmarked'
  status?: 'published' | 'hidden' | 'all'
  limit?: number
  offset?: number
}

export interface MakerStore {
  listCommunityScripts(opts: ListCommunityScriptsOptions): { items: MakerCommunityScriptItem[]; total: number }
  getCommunityScriptBySlug(slug: string, options?: { incrementView?: boolean; includeHiddenForUserId?: string | null }): MakerCommunityScriptDetail | null
  getCommunityScriptById(id: string): MakerCommunityScriptDetail | null
  createCommunityScript(userId: string, input: ValidCommunityScriptInput, nowIso?: string): MakerCommunityScriptDetail
  updateCommunityScript(
    id: string,
    userId: string,
    input: ValidCommunityScriptInput,
    nowIso?: string,
  ): { ok: true; item: MakerCommunityScriptDetail; replacedCover: string | null } | { ok: false; status: number; error: string }
  deleteCommunityScript(
    id: string,
    ownerUserId: string | null,
  ): { ok: true; deletedCover: string | null } | { ok: false; status: number; error: string }
  adminPatchCommunityScript(
    id: string,
    patch: { isPinned?: boolean; status?: MakerScriptStatus },
    nowIso?: string,
  ): { ok: true; item: MakerCommunityScriptItem } | { ok: false; status: number; error: string }
  toggleInteraction(
    userId: string,
    scriptId: string,
    kind: MakerInteractionKind,
    nowIso?: string,
  ): { ok: true; active: boolean; likeCount: number; bookmarkCount: number } | { ok: false; status: number; error: string }
  listRolePacks(options: { enabledOnly: boolean; includeRoles: boolean }): MakerRolePackItem[]
  createRolePack(input: ValidRolePackInput, nowIso?: string): { ok: true; pack: MakerRolePackItem } | { ok: false; status: number; error: string }
  updateRolePack(id: string, patch: ValidRolePackPatch, nowIso?: string): { ok: true; pack: MakerRolePackItem } | { ok: false; status: number; error: string }
  deleteRolePack(id: string): { ok: true } | { ok: false; status: number; error: string }
}

const SCRIPT_BASE_SELECT = `
  s.id, s.slug, s.user_id, s.title, s.subtitle, s.author_name, s.summary,
  s.role_set, s.player_count_label, s.difficulty, s.tags_json, s.role_count,
  s.script_json, s.design_json, s.cover_filename, s.view_count, s.like_count,
  s.bookmark_count, s.is_pinned, s.status, s.created_at, s.updated_at,
  u.handle AS author_handle, u.display_name AS author_display_name
`

/** SQLite data store for script-maker community scripts, interactions, and expansion role packs. */
export function createMakerStore(db: DatabaseSync): MakerStore {
  function allocateUniqueSlug(): string {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const slug = generateMakerSlug(10)
      const exists = db.prepare('SELECT 1 FROM maker_community_scripts WHERE slug = ?').get(slug)
      if (!exists) return slug
    }
    return generateMakerSlug(14)
  }

  return {
    listCommunityScripts(opts) {
      const clauses: string[] = []
      const params: SQLInputValue[] = []
      const viewerId = opts.viewerUserId ?? null

      if (opts.scope === 'mine' && viewerId) {
        clauses.push('s.user_id = ?')
        params.push(viewerId)
      } else if (opts.scope === 'bookmarked' && viewerId) {
        clauses.push(
          "EXISTS (SELECT 1 FROM maker_script_interactions mi WHERE mi.script_id = s.id AND mi.user_id = ? AND mi.kind = 'bookmark')",
        )
        params.push(viewerId)
        clauses.push("s.status = 'published'")
      } else if (opts.status === 'published' || !opts.status) {
        clauses.push("s.status = 'published'")
      } else if (opts.status === 'hidden') {
        clauses.push("s.status = 'hidden'")
      }

      if (opts.roleSet && opts.roleSet !== 'all') {
        clauses.push('s.role_set = ?')
        params.push(opts.roleSet)
      }
      if (opts.difficulty && opts.difficulty !== 'all') {
        clauses.push('s.difficulty = ?')
        params.push(opts.difficulty)
      }
      if (opts.search && opts.search.trim()) {
        const q = `%${opts.search.trim().toLowerCase()}%`
        clauses.push(
          '(LOWER(s.title) LIKE ? OR LOWER(s.subtitle) LIKE ? OR LOWER(s.summary) LIKE ? OR LOWER(s.author_name) LIKE ? OR LOWER(s.tags_json) LIKE ? OR LOWER(u.handle) LIKE ?)',
        )
        params.push(q, q, q, q, q, q)
      }

      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      let orderSql = 'ORDER BY s.is_pinned DESC, s.updated_at DESC'
      if (opts.sort === 'popular') {
        orderSql = 'ORDER BY s.is_pinned DESC, s.like_count DESC, s.bookmark_count DESC, s.updated_at DESC'
      } else if (opts.sort === 'bookmarked') {
        orderSql = 'ORDER BY s.is_pinned DESC, s.bookmark_count DESC, s.like_count DESC, s.updated_at DESC'
      }

      const limit = Math.max(1, Math.min(100, Math.floor(opts.limit ?? 30)))
      const offset = Math.max(0, Math.floor(opts.offset ?? 0))

      const countRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM maker_community_scripts s LEFT JOIN users u ON u.id = s.user_id ${whereSql}`,
        )
        .get(...params) as { cnt: number }

      const viewerFields = viewerId
        ? `,
          CASE WHEN EXISTS (
            SELECT 1 FROM maker_script_interactions mi WHERE mi.script_id = s.id AND mi.user_id = ? AND mi.kind = 'like'
          ) THEN 1 ELSE 0 END AS viewer_liked,
          CASE WHEN EXISTS (
            SELECT 1 FROM maker_script_interactions mi WHERE mi.script_id = s.id AND mi.user_id = ? AND mi.kind = 'bookmark'
          ) THEN 1 ELSE 0 END AS viewer_bookmarked`
        : ''

      const queryParams: SQLInputValue[] = viewerId
        ? [viewerId, viewerId, ...params, limit, offset]
        : [...params, limit, offset]

      const rows = db
        .prepare(
          `SELECT ${SCRIPT_BASE_SELECT} ${viewerFields}
           FROM maker_community_scripts s
           LEFT JOIN users u ON u.id = s.user_id
           ${whereSql}
           ${orderSql}
           LIMIT ? OFFSET ?`,
        )
        .all(...queryParams) as unknown as CommunityScriptRow[]

      return {
        items: rows.map(mapScriptItem),
        total: Number(countRow?.cnt ?? 0),
      }
    },

    getCommunityScriptBySlug(slug, options) {
      const row = db
        .prepare(
          `SELECT ${SCRIPT_BASE_SELECT}
           FROM maker_community_scripts s
           LEFT JOIN users u ON u.id = s.user_id
           WHERE s.slug = ?`,
        )
        .get(slug) as CommunityScriptRow | undefined
      if (!row) return null
      if (row.status !== 'published') {
        if (!options?.includeHiddenForUserId || row.user_id !== options.includeHiddenForUserId) {
          return null
        }
      }
      if (options?.incrementView && row.status === 'published') {
        db.prepare('UPDATE maker_community_scripts SET view_count = view_count + 1 WHERE id = ?').run(row.id)
        row.view_count += 1
      }
      return mapScriptDetail(row)
    },

    getCommunityScriptById(id) {
      const row = db
        .prepare(
          `SELECT ${SCRIPT_BASE_SELECT}
           FROM maker_community_scripts s
           LEFT JOIN users u ON u.id = s.user_id
           WHERE s.id = ?`,
        )
        .get(id) as CommunityScriptRow | undefined
      return row ? mapScriptDetail(row) : null
    },

    createCommunityScript(userId, input, nowIso = new Date().toISOString()) {
      const id = crypto.randomUUID()
      const slug = allocateUniqueSlug()
      db.prepare(
        `INSERT INTO maker_community_scripts (
          id, slug, user_id, title, subtitle, author_name, summary,
          role_set, player_count_label, difficulty, tags_json, role_count,
          script_json, design_json, cover_filename, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        slug,
        userId,
        input.title,
        input.subtitle,
        input.authorName,
        input.summary,
        input.roleSet,
        input.playerCountLabel,
        input.difficulty,
        JSON.stringify(input.tags),
        input.roleCount,
        input.scriptJson,
        input.designJson,
        input.coverFilename,
        input.status,
        nowIso,
        nowIso,
      )
      return this.getCommunityScriptById(id)!
    },

    updateCommunityScript(id, userId, input, nowIso = new Date().toISOString()) {
      const existing = db
        .prepare('SELECT id, user_id, cover_filename FROM maker_community_scripts WHERE id = ?')
        .get(id) as { id: string; user_id: string; cover_filename: string | null } | undefined
      if (!existing) {
        return { ok: false, status: 404, error: '剧本不存在' }
      }
      if (existing.user_id !== userId) {
        return { ok: false, status: 403, error: '只能修改自己发布的剧本' }
      }
      const nextCover = input.coverFilename !== null ? input.coverFilename : existing.cover_filename
      const replacedCover =
        existing.cover_filename && nextCover !== existing.cover_filename
          ? existing.cover_filename
          : null

      db.prepare(
        `UPDATE maker_community_scripts
         SET title = ?, subtitle = ?, author_name = ?, summary = ?,
             role_set = ?, player_count_label = ?, difficulty = ?, tags_json = ?,
             role_count = ?, script_json = ?, design_json = ?, cover_filename = ?,
             status = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        input.title,
        input.subtitle,
        input.authorName,
        input.summary,
        input.roleSet,
        input.playerCountLabel,
        input.difficulty,
        JSON.stringify(input.tags),
        input.roleCount,
        input.scriptJson,
        input.designJson,
        nextCover,
        input.status,
        nowIso,
        id,
      )
      return {
        ok: true,
        item: this.getCommunityScriptById(id)!,
        replacedCover,
      }
    },

    deleteCommunityScript(id, ownerUserId) {
      const existing = db
        .prepare('SELECT id, user_id, cover_filename FROM maker_community_scripts WHERE id = ?')
        .get(id) as { id: string; user_id: string; cover_filename: string | null } | undefined
      if (!existing) {
        return { ok: false, status: 404, error: '剧本不存在' }
      }
      if (ownerUserId !== null && existing.user_id !== ownerUserId) {
        return { ok: false, status: 403, error: '无权删除他人发布的剧本' }
      }
      db.prepare('DELETE FROM maker_community_scripts WHERE id = ?').run(id)
      return { ok: true, deletedCover: existing.cover_filename }
    },

    adminPatchCommunityScript(id, patch, nowIso = new Date().toISOString()) {
      const existing = db.prepare('SELECT id FROM maker_community_scripts WHERE id = ?').get(id)
      if (!existing) {
        return { ok: false, status: 404, error: '剧本不存在' }
      }
      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.isPinned !== undefined) {
        sets.push('is_pinned = ?')
        params.push(patch.isPinned ? 1 : 0)
      }
      if (patch.status !== undefined) {
        sets.push('status = ?')
        params.push(patch.status)
      }
      sets.push('updated_at = ?')
      params.push(nowIso, id)
      db.prepare(`UPDATE maker_community_scripts SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      return { ok: true, item: this.getCommunityScriptById(id)! }
    },

    toggleInteraction(userId, scriptId, kind, nowIso = new Date().toISOString()) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const script = db
          .prepare('SELECT id, status, like_count, bookmark_count FROM maker_community_scripts WHERE id = ?')
          .get(scriptId) as { id: string; status: string; like_count: number; bookmark_count: number } | undefined
        if (!script || script.status !== 'published') {
          db.exec('ROLLBACK')
          return { ok: false, status: 404, error: '剧本不存在或已下架' }
        }
        const existing = db
          .prepare('SELECT 1 FROM maker_script_interactions WHERE user_id = ? AND script_id = ? AND kind = ?')
          .get(userId, scriptId, kind)
        let active: boolean
        const col = kind === 'like' ? 'like_count' : 'bookmark_count'
        if (existing) {
          db.prepare('DELETE FROM maker_script_interactions WHERE user_id = ? AND script_id = ? AND kind = ?').run(
            userId,
            scriptId,
            kind,
          )
          db.prepare(`UPDATE maker_community_scripts SET ${col} = MAX(0, ${col} - 1) WHERE id = ?`).run(scriptId)
          active = false
        } else {
          db.prepare(
            'INSERT INTO maker_script_interactions (user_id, script_id, kind, created_at) VALUES (?, ?, ?, ?)',
          ).run(userId, scriptId, kind, nowIso)
          db.prepare(`UPDATE maker_community_scripts SET ${col} = ${col} + 1 WHERE id = ?`).run(scriptId)
          active = true
        }
        const updated = db
          .prepare('SELECT like_count, bookmark_count FROM maker_community_scripts WHERE id = ?')
          .get(scriptId) as { like_count: number; bookmark_count: number }
        db.exec('COMMIT')
        return {
          ok: true,
          active,
          likeCount: updated.like_count,
          bookmarkCount: updated.bookmark_count,
        }
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },

    listRolePacks(options) {
      const where = options.enabledOnly ? 'WHERE enabled = 1' : ''
      const rows = db
        .prepare(
          `SELECT id, slug, name, description, roles_json, role_count, enabled, sort_order, created_at, updated_at
           FROM maker_role_packs ${where}
           ORDER BY sort_order ASC, created_at ASC`,
        )
        .all() as unknown as RolePackRow[]
      return rows.map((row) => mapRolePack(row, options.includeRoles))
    },

    createRolePack(input, nowIso = new Date().toISOString()) {
      const dup = db.prepare('SELECT 1 FROM maker_role_packs WHERE slug = ?').get(input.slug)
      if (dup) {
        return { ok: false, status: 409, error: '该角色包标识已存在' }
      }
      const id = crypto.randomUUID()
      db.prepare(
        `INSERT INTO maker_role_packs (
          id, slug, name, description, roles_json, role_count, enabled, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.slug,
        input.name,
        input.description,
        input.rolesJson,
        input.roleCount,
        input.enabled ? 1 : 0,
        input.sortOrder,
        nowIso,
        nowIso,
      )
      const row = db
        .prepare('SELECT * FROM maker_role_packs WHERE id = ?')
        .get(id) as unknown as RolePackRow
      return { ok: true, pack: mapRolePack(row, true) }
    },

    updateRolePack(id, patch, nowIso = new Date().toISOString()) {
      const existing = db.prepare('SELECT id FROM maker_role_packs WHERE id = ?').get(id)
      if (!existing) {
        return { ok: false, status: 404, error: '角色包不存在' }
      }
      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.name !== undefined) {
        sets.push('name = ?')
        params.push(patch.name)
      }
      if (patch.description !== undefined) {
        sets.push('description = ?')
        params.push(patch.description)
      }
      if (patch.rolesJson !== undefined) {
        sets.push('roles_json = ?')
        params.push(patch.rolesJson)
      }
      if (patch.roleCount !== undefined) {
        sets.push('role_count = ?')
        params.push(patch.roleCount)
      }
      if (patch.enabled !== undefined) {
        sets.push('enabled = ?')
        params.push(patch.enabled ? 1 : 0)
      }
      if (patch.sortOrder !== undefined) {
        sets.push('sort_order = ?')
        params.push(patch.sortOrder)
      }
      sets.push('updated_at = ?')
      params.push(nowIso, id)
      db.prepare(`UPDATE maker_role_packs SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      const row = db
        .prepare('SELECT * FROM maker_role_packs WHERE id = ?')
        .get(id) as unknown as RolePackRow
      return { ok: true, pack: mapRolePack(row, true) }
    },

    deleteRolePack(id) {
      const info = db.prepare('DELETE FROM maker_role_packs WHERE id = ?').run(id)
      if (info.changes === 0) {
        return { ok: false, status: 404, error: '角色包不存在' }
      }
      return { ok: true }
    },
  }
}
