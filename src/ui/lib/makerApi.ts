import type { MakerRolePack } from '@/lib/maker/types'
import { parseRolePackJson } from '@/lib/maker/jsonCodec'

export type MakerRoleSet =
  | 'official'
  | 'huadeng'
  | 'shanyu'
  | 'experimental'
  | 'homebrew'
  | 'mixed'

export type MakerDifficulty = 'beginner' | 'normal' | 'advanced'
export type MakerScriptStatus = 'published' | 'hidden'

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

export interface AdminMakerRolePackRaw {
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

async function readApiError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string }
    if (data?.error) return data.error
  } catch {
    // Ignore parse error
  }
  return fallback
}

function hydrateRolePack(raw: AdminMakerRolePackRaw): MakerRolePack {
  let roles: MakerRolePack['roles'] = []
  if (raw.rolesJson) {
    try {
      roles = parseRolePackJson(raw.rolesJson, raw.name).roles.map((r) => ({
        ...r,
        sourcePack: raw.name,
      }))
    } catch {
      roles = []
    }
  }
  return {
    id: raw.id,
    slug: raw.slug,
    name: raw.name,
    description: raw.description,
    source: 'admin',
    roles,
    enabled: raw.enabled,
    sortOrder: raw.sortOrder,
  }
}

// --- User Maker APIs ---
export async function fetchEnabledRolePacks(): Promise<MakerRolePack[]> {
  const res = await fetch('/api/maker/role-packs', { credentials: 'include' })
  if (!res.ok) throw new Error(await readApiError(res, '读取拓展角色包失败'))
  const data = (await res.json()) as { items: AdminMakerRolePackRaw[] }
  return (data.items ?? []).map(hydrateRolePack)
}

export async function fetchCommunityScripts(params: {
  q?: string
  roleSet?: string
  difficulty?: string
  scope?: 'all' | 'mine' | 'bookmarked'
  sort?: 'latest' | 'popular' | 'bookmarked'
  limit?: number
  offset?: number
}): Promise<{ items: MakerCommunityScriptItem[]; total: number }> {
  const qs = new URLSearchParams()
  if (params.q) qs.set('q', params.q)
  if (params.roleSet && params.roleSet !== 'all') qs.set('roleSet', params.roleSet)
  if (params.difficulty && params.difficulty !== 'all') qs.set('difficulty', params.difficulty)
  if (params.scope && params.scope !== 'all') qs.set('scope', params.scope)
  if (params.sort) qs.set('sort', params.sort)
  if (params.limit) qs.set('limit', String(params.limit))
  if (params.offset) qs.set('offset', String(params.offset))
  const res = await fetch(`/api/maker/community?${qs.toString()}`, { credentials: 'include' })
  if (!res.ok) throw new Error(await readApiError(res, '读取社区剧本库失败'))
  return res.json()
}

export async function fetchPublicCommunityScriptBySlug(
  slug: string,
): Promise<MakerCommunityScriptDetail | null> {
  const res = await fetch(`/api/maker/community/${encodeURIComponent(slug)}`, {
    credentials: 'include',
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(await readApiError(res, '读取剧本详情失败'))
  const data = (await res.json()) as { item: MakerCommunityScriptDetail }
  return data.item
}

export async function uploadMakerCover(blob: Blob): Promise<{ filename: string; url: string }> {
  const contentType = blob.type === 'image/png' || blob.type === 'image/jpeg' ? blob.type : 'image/webp'
  const res = await fetch('/api/maker/covers', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': contentType },
    body: blob,
  })
  if (!res.ok) throw new Error(await readApiError(res, '上传封面失败'))
  return res.json()
}

export interface PublishMakerScriptPayload {
  title: string
  subtitle: string
  authorName: string
  summary: string
  roleSet: MakerRoleSet
  playerCountLabel: string
  difficulty: MakerDifficulty
  tags: string[]
  scriptJson: string
  designJson: string
  coverFilename?: string | null
  status?: MakerScriptStatus
}

export async function publishCommunityScript(
  payload: PublishMakerScriptPayload,
): Promise<MakerCommunityScriptDetail> {
  const res = await fetch('/api/maker/community', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readApiError(res, '发布剧本失败'))
  const data = (await res.json()) as { item: MakerCommunityScriptDetail }
  return data.item
}

export async function updateCommunityScript(
  id: string,
  payload: PublishMakerScriptPayload,
): Promise<MakerCommunityScriptDetail> {
  const res = await fetch(`/api/maker/community/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readApiError(res, '更新剧本失败'))
  const data = (await res.json()) as { item: MakerCommunityScriptDetail }
  return data.item
}

export async function deleteCommunityScript(id: string): Promise<void> {
  const res = await fetch(`/api/maker/community/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) throw new Error(await readApiError(res, '删除剧本失败'))
}

export async function toggleCommunityScriptInteraction(
  id: string,
  kind: 'like' | 'bookmark',
): Promise<{ active: boolean; likeCount: number; bookmarkCount: number }> {
  const res = await fetch(`/api/maker/community/${encodeURIComponent(id)}/${kind}`, {
    method: 'POST',
    credentials: 'include',
  })
  if (!res.ok) throw new Error(await readApiError(res, '操作失败'))
  return res.json()
}

// --- Admin Maker APIs ---
export async function fetchAdminMakerCommunity(params?: {
  status?: 'all' | 'published' | 'hidden'
  q?: string
}): Promise<{ items: MakerCommunityScriptItem[]; total: number }> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.q) qs.set('q', params.q)
  const res = await fetch(`/api/admin/maker/community?${qs.toString()}`, {
    credentials: 'include',
  })
  if (!res.ok) throw new Error(await readApiError(res, '获取社区剧本失败'))
  return res.json()
}

export async function adminPatchMakerCommunity(
  id: string,
  patch: { isPinned?: boolean; status?: MakerScriptStatus },
): Promise<MakerCommunityScriptItem> {
  const res = await fetch(`/api/admin/maker/community/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new Error(await readApiError(res, '更新社区剧本状态失败'))
  const data = (await res.json()) as { item: MakerCommunityScriptItem }
  return data.item
}

export async function adminDeleteMakerCommunity(id: string): Promise<void> {
  const res = await fetch(`/api/admin/maker/community/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) throw new Error(await readApiError(res, '删除社区剧本失败'))
}

export async function fetchAdminRolePacks(): Promise<AdminMakerRolePackRaw[]> {
  const res = await fetch('/api/admin/maker/role-packs', { credentials: 'include' })
  if (!res.ok) throw new Error(await readApiError(res, '获取拓展角色包失败'))
  const data = (await res.json()) as { items: AdminMakerRolePackRaw[] }
  return data.items ?? []
}

export async function adminCreateRolePack(payload: {
  slug: string
  name: string
  description: string
  rolesJson: string
  enabled: boolean
  sortOrder: number
}): Promise<AdminMakerRolePackRaw> {
  const res = await fetch('/api/admin/maker/role-packs', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readApiError(res, '上传拓展角色包失败'))
  const data = (await res.json()) as { pack: AdminMakerRolePackRaw }
  return data.pack
}

export async function adminUpdateRolePack(
  id: string,
  patch: Partial<{
    name: string
    description: string
    rolesJson: string
    enabled: boolean
    sortOrder: number
  }>,
): Promise<AdminMakerRolePackRaw> {
  const res = await fetch(`/api/admin/maker/role-packs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) throw new Error(await readApiError(res, '更新拓展角色包失败'))
  const data = (await res.json()) as { pack: AdminMakerRolePackRaw }
  return data.pack
}

export async function adminDeleteRolePack(id: string): Promise<void> {
  const res = await fetch(`/api/admin/maker/role-packs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  })
  if (!res.ok) throw new Error(await readApiError(res, '删除拓展角色包失败'))
}
