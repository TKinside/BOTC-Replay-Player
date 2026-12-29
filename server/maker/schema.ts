import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { detectImageMimeFromBytes } from '../imageProxy.ts'

export type MakerRoleSet =
  | 'official'
  | 'huadeng'
  | 'shanyu'
  | 'experimental'
  | 'homebrew'
  | 'mixed'

export type MakerDifficulty = 'beginner' | 'normal' | 'advanced'
export type MakerScriptStatus = 'published' | 'hidden'
export type MakerInteractionKind = 'like' | 'bookmark'

export const MAKER_ROLE_SETS: readonly MakerRoleSet[] = [
  'official',
  'huadeng',
  'shanyu',
  'experimental',
  'homebrew',
  'mixed',
]

export const MAKER_DIFFICULTIES: readonly MakerDifficulty[] = [
  'beginner',
  'normal',
  'advanced',
]

export const MAKER_STATUSES: readonly MakerScriptStatus[] = [
  'published',
  'hidden',
]

export const MAX_COVER_BYTES = Math.floor(1.5 * 1024 * 1024)
export const MAX_SCRIPT_JSON_BYTES = 512 * 1024
export const MAX_DESIGN_JSON_BYTES = 256 * 1024
export const MAX_ROLE_PACK_JSON_BYTES = 2 * 1024 * 1024
export const MAX_TAGS = 10
export const MAX_TAG_LEN = 16
export const MAX_TITLE_LEN = 64
export const MAX_SUBTITLE_LEN = 80
export const MAX_AUTHOR_LEN = 48
export const MAX_SUMMARY_LEN = 400
export const MAX_PLAYER_COUNT_LEN = 32
export const MAX_PACK_NAME_LEN = 32
export const MAX_PACK_DESC_LEN = 160
export const PACK_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/
export const SAFE_COVER_FILENAME_RE = /^[a-f0-9-]+\.(png|jpg|webp)$/i

const COVER_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
}

const COVER_EXT_TO_MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
}

export interface MakerCommunityScriptItem {
  id: string
  slug: string
  userId: string
  authorHandle: string
  authorDisplayName: string
  title: string
  subtitle: string
  authorName: string
  summary: string
  roleSet: MakerRoleSet
  playerCountLabel: string
  difficulty: MakerDifficulty
  tags: string[]
  roleCount: number
  coverUrl: string | null
  coverFilename: string | null
  viewCount: number
  likeCount: number
  bookmarkCount: number
  isPinned: boolean
  status: MakerScriptStatus
  viewerLiked?: boolean
  viewerBookmarked?: boolean
  createdAt: string
  updatedAt: string
}

export interface MakerCommunityScriptDetail extends MakerCommunityScriptItem {
  scriptJson: string
  designJson: string
}

export interface MakerRolePackItem {
  id: string
  slug: string
  name: string
  description: string
  rolesJson?: string
  roleCount: number
  enabled: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface ValidCommunityScriptInput {
  title: string
  subtitle: string
  authorName: string
  summary: string
  roleSet: MakerRoleSet
  playerCountLabel: string
  difficulty: MakerDifficulty
  tags: string[]
  roleCount: number
  scriptJson: string
  designJson: string
  coverFilename: string | null
  status: MakerScriptStatus
}

export interface ValidRolePackInput {
  slug: string
  name: string
  description: string
  rolesJson: string
  roleCount: number
  enabled: boolean
  sortOrder: number
}

export interface ValidRolePackPatch {
  name?: string
  description?: string
  rolesJson?: string
  roleCount?: number
  enabled?: boolean
  sortOrder?: number
}

export function isSafeCoverFilename(filename: string): boolean {
  return (
    typeof filename === 'string' &&
    filename.length <= 128 &&
    !filename.includes('..') &&
    !filename.includes('/') &&
    !filename.includes('\\') &&
    SAFE_COVER_FILENAME_RE.test(filename)
  )
}

export function resolveCoverMimeFromFilename(filename: string): string | null {
  if (!isSafeCoverFilename(filename)) return null
  const ext = path.extname(filename).toLowerCase()
  return COVER_EXT_TO_MIME[ext] ?? null
}

export function generateMakerSlug(length = 10): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length]
  }
  return out
}

export function saveMakerCoverImage(
  coversDir: string,
  buffer: Uint8Array,
): { ok: true; filename: string; url: string; mime: string; size: number } | { ok: false; status: number; error: string } {
  if (!buffer || buffer.byteLength === 0) {
    return { ok: false, status: 400, error: '封面图片不能为空' }
  }
  if (buffer.byteLength > MAX_COVER_BYTES) {
    return { ok: false, status: 413, error: '封面图片不能超过 1.5MB' }
  }
  const detectedMime = detectImageMimeFromBytes(buffer)
  if (!detectedMime) {
    return { ok: false, status: 400, error: '无法识别为有效图片文件' }
  }
  const ext = COVER_MIME_TO_EXT[detectedMime]
  if (!ext) {
    return { ok: false, status: 400, error: '封面仅支持 PNG、JPEG 或 WebP 格式' }
  }
  fs.mkdirSync(coversDir, { recursive: true })
  const filename = `${crypto.randomUUID()}${ext}`
  fs.writeFileSync(path.join(coversDir, filename), buffer)
  return {
    ok: true,
    filename,
    url: `/api/maker/covers/${filename}`,
    mime: detectedMime,
    size: buffer.byteLength,
  }
}

export function unlinkCoverIfPresent(coversDir: string, filename: string | null | undefined): void {
  if (!filename || !isSafeCoverFilename(filename)) return
  try {
    const full = path.join(coversDir, filename)
    if (fs.existsSync(full)) {
      fs.unlinkSync(full)
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const clean = item.trim().slice(0, MAX_TAG_LEN)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= MAX_TAGS) break
  }
  return out
}

function countRolesInScriptJson(scriptJson: string): { ok: true; count: number } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(scriptJson)
  } catch {
    return { ok: false, error: '剧本 JSON 格式无效' }
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: '剧本 JSON 须为数组格式' }
  }
  let count = 0
  for (const entry of parsed) {
    if (typeof entry === 'string' && entry.trim()) {
      count += 1
      continue
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const id = (entry as Record<string, unknown>).id
      if (id === '_meta') continue
      if (typeof id === 'string' && id.trim()) {
        count += 1
      } else if (typeof (entry as Record<string, unknown>).name === 'string') {
        count += 1
      }
    }
  }
  if (count < 1 || count > 200) {
    return { ok: false, error: '剧本角色数量须在 1–200 之间' }
  }
  return { ok: true, count }
}

export function validateCommunityScriptInput(
  body: unknown,
): { ok: true; value: ValidCommunityScriptInput } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体无效' }
  }
  const obj = body as Record<string, unknown>
  const title = typeof obj.title === 'string' ? obj.title.trim() : ''
  if (!title || title.length > MAX_TITLE_LEN) {
    return { ok: false, status: 400, error: `标题长度须在 1–${MAX_TITLE_LEN} 字之间` }
  }
  const subtitle = typeof obj.subtitle === 'string' ? obj.subtitle.trim().slice(0, MAX_SUBTITLE_LEN) : ''
  const authorName = typeof obj.authorName === 'string' ? obj.authorName.trim().slice(0, MAX_AUTHOR_LEN) : ''
  const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, MAX_SUMMARY_LEN) : ''
  const playerCountLabel =
    typeof obj.playerCountLabel === 'string' && obj.playerCountLabel.trim()
      ? obj.playerCountLabel.trim().slice(0, MAX_PLAYER_COUNT_LEN)
      : '7-15人'

  const roleSetRaw = typeof obj.roleSet === 'string' ? obj.roleSet.trim() : 'official'
  const roleSet: MakerRoleSet = (MAKER_ROLE_SETS as readonly string[]).includes(roleSetRaw)
    ? (roleSetRaw as MakerRoleSet)
    : 'official'

  const diffRaw = typeof obj.difficulty === 'string' ? obj.difficulty.trim() : 'normal'
  const difficulty: MakerDifficulty = (MAKER_DIFFICULTIES as readonly string[]).includes(diffRaw)
    ? (diffRaw as MakerDifficulty)
    : 'normal'

  const statusRaw = typeof obj.status === 'string' ? obj.status.trim() : 'published'
  const status: MakerScriptStatus = (MAKER_STATUSES as readonly string[]).includes(statusRaw)
    ? (statusRaw as MakerScriptStatus)
    : 'published'

  const rawScriptJson =
    typeof obj.scriptJson === 'string'
      ? obj.scriptJson
      : obj.scriptJson !== undefined
        ? JSON.stringify(obj.scriptJson)
        : ''
  if (!rawScriptJson || Buffer.byteLength(rawScriptJson, 'utf8') > MAX_SCRIPT_JSON_BYTES) {
    return { ok: false, status: 400, error: '剧本 JSON 不能为空且须小于 512KB' }
  }
  const roleCountCheck = countRolesInScriptJson(rawScriptJson)
  if (!roleCountCheck.ok) {
    return { ok: false, status: 400, error: roleCountCheck.error }
  }

  const rawDesignJson =
    typeof obj.designJson === 'string'
      ? obj.designJson
      : obj.designJson !== undefined
        ? JSON.stringify(obj.designJson)
        : '{}'
  if (Buffer.byteLength(rawDesignJson, 'utf8') > MAX_DESIGN_JSON_BYTES) {
    return { ok: false, status: 400, error: '版式配置须小于 256KB' }
  }
  try {
    JSON.parse(rawDesignJson)
  } catch {
    return { ok: false, status: 400, error: '版式配置 JSON 无效' }
  }

  let coverFilename: string | null = null
  if (typeof obj.coverFilename === 'string' && obj.coverFilename.trim()) {
    const fn = obj.coverFilename.trim()
    if (!isSafeCoverFilename(fn)) {
      return { ok: false, status: 400, error: '封面文件名无效' }
    }
    coverFilename = fn
  }

  return {
    ok: true,
    value: {
      title,
      subtitle,
      authorName,
      summary,
      roleSet,
      playerCountLabel,
      difficulty,
      tags: normalizeTags(obj.tags),
      roleCount: roleCountCheck.count,
      scriptJson: rawScriptJson,
      designJson: rawDesignJson,
      coverFilename,
      status,
    },
  }
}

export function validateAdminCommunityPatch(
  body: unknown,
): { ok: true; value: { isPinned?: boolean; status?: MakerScriptStatus } } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体无效' }
  }
  const obj = body as Record<string, unknown>
  const patch: { isPinned?: boolean; status?: MakerScriptStatus } = {}
  if ('isPinned' in obj) {
    if (typeof obj.isPinned !== 'boolean') {
      return { ok: false, status: 400, error: '置顶参数无效' }
    }
    patch.isPinned = obj.isPinned
  }
  if ('status' in obj) {
    const s = typeof obj.status === 'string' ? obj.status.trim() : ''
    if (!(MAKER_STATUSES as readonly string[]).includes(s)) {
      return { ok: false, status: 400, error: '状态参数无效' }
    }
    patch.status = s as MakerScriptStatus
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}

function parseRolePackArray(raw: string): { ok: true; count: number; normalizedJson: string } | { ok: false; error: string } {
  if (Buffer.byteLength(raw, 'utf8') > MAX_ROLE_PACK_JSON_BYTES) {
    return { ok: false, error: '角色包 JSON 须小于 2MB' }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false, error: '角色包 JSON 格式无效' }
  }
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).roles)
      ? ((parsed as Record<string, unknown>).roles as unknown[])
      : null
  if (!arr) {
    return { ok: false, error: '角色包须为角色数组或包含 roles 数组的对象' }
  }
  const roles = arr.filter((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false
    const rec = item as Record<string, unknown>
    if (rec.id === '_meta') return false
    return typeof rec.id === 'string' || typeof rec.name === 'string'
  })
  if (roles.length < 1 || roles.length > 500) {
    return { ok: false, error: '角色包内有效角色数量须在 1–500 之间' }
  }
  return { ok: true, count: roles.length, normalizedJson: JSON.stringify(roles) }
}

export function validateCreateRolePackInput(
  body: unknown,
): { ok: true; value: ValidRolePackInput } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体无效' }
  }
  const obj = body as Record<string, unknown>
  const slug = typeof obj.slug === 'string' ? obj.slug.trim().toLowerCase() : ''
  if (!PACK_SLUG_RE.test(slug)) {
    return { ok: false, status: 400, error: '角色包标识须为 2–32 位小写字母、数字、下划线或连字符' }
  }
  const name = typeof obj.name === 'string' ? obj.name.trim() : ''
  if (!name || name.length > MAX_PACK_NAME_LEN) {
    return { ok: false, status: 400, error: `角色包名称长度须在 1–${MAX_PACK_NAME_LEN} 字之间` }
  }
  const description = typeof obj.description === 'string' ? obj.description.trim().slice(0, MAX_PACK_DESC_LEN) : ''
  const rawRoles =
    typeof obj.rolesJson === 'string'
      ? obj.rolesJson
      : obj.rolesJson !== undefined
        ? JSON.stringify(obj.rolesJson)
        : ''
  const parsed = parseRolePackArray(rawRoles)
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error }
  }
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true
  const sortOrder =
    typeof obj.sortOrder === 'number' && Number.isFinite(obj.sortOrder)
      ? Math.max(0, Math.min(9999, Math.floor(obj.sortOrder)))
      : 100
  return {
    ok: true,
    value: {
      slug,
      name,
      description,
      rolesJson: parsed.normalizedJson,
      roleCount: parsed.count,
      enabled,
      sortOrder,
    },
  }
}

export function validateUpdateRolePackInput(
  body: unknown,
): { ok: true; value: ValidRolePackPatch } | { ok: false; status: number; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体无效' }
  }
  const obj = body as Record<string, unknown>
  const patch: ValidRolePackPatch = {}
  if ('name' in obj) {
    const name = typeof obj.name === 'string' ? obj.name.trim() : ''
    if (!name || name.length > MAX_PACK_NAME_LEN) {
      return { ok: false, status: 400, error: `角色包名称长度须在 1–${MAX_PACK_NAME_LEN} 字之间` }
    }
    patch.name = name
  }
  if ('description' in obj) {
    patch.description = typeof obj.description === 'string' ? obj.description.trim().slice(0, MAX_PACK_DESC_LEN) : ''
  }
  if ('rolesJson' in obj && obj.rolesJson !== undefined) {
    const rawRoles = typeof obj.rolesJson === 'string' ? obj.rolesJson : JSON.stringify(obj.rolesJson)
    const parsed = parseRolePackArray(rawRoles)
    if (!parsed.ok) {
      return { ok: false, status: 400, error: parsed.error }
    }
    patch.rolesJson = parsed.normalizedJson
    patch.roleCount = parsed.count
  }
  if ('enabled' in obj) {
    if (typeof obj.enabled !== 'boolean') {
      return { ok: false, status: 400, error: '启用开关无效' }
    }
    patch.enabled = obj.enabled
  }
  if ('sortOrder' in obj) {
    const so = typeof obj.sortOrder === 'number' ? Math.floor(obj.sortOrder) : NaN
    if (!Number.isFinite(so) || so < 0 || so > 9999) {
      return { ok: false, status: 400, error: '排序值须在 0–9999 之间' }
    }
    patch.sortOrder = so
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}
