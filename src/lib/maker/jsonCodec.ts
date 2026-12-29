import { parseTownsquareScript } from '@/adapters/script/townsquareJson'
import type { ScriptSnapshot } from '@/domain/types'
import {
  DEFAULT_MAKER_DESIGN,
  type MakerDraft,
  type MakerJinxEntry,
  type MakerRoleItem,
  type MakerRoleTeam,
} from './types'

const VALID_TEAMS: ReadonlySet<string> = new Set([
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
])

function normalizeTeam(raw: unknown): MakerRoleTeam {
  if (typeof raw !== 'string') return 'townsfolk'
  const lower = raw.trim().toLowerCase()
  if (lower === 'traveller') return 'traveler'
  if (VALID_TEAMS.has(lower)) return lower as MakerRoleTeam
  return 'townsfolk'
}

function normalizeRoleId(raw: unknown, fallbackName: string): string {
  const base = typeof raw === 'string' && raw.trim()
    ? raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, '')
    : ''
  if (base) return base
  const hash = Array.from(fallbackName).reduce((acc, ch) => ((acc * 31 + ch.charCodeAt(0)) | 0), 7)
  return `custom_${Math.abs(hash).toString(36)}`
}

function parseJinxesField(raw: unknown): MakerJinxEntry[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const out: MakerJinxEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const targetId = typeof rec.id === 'string' ? rec.id : typeof rec.targetId === 'string' ? rec.targetId : undefined
    const targetName = typeof rec.targetName === 'string' && rec.targetName.trim()
      ? rec.targetName.trim()
      : (targetId ?? '')
    const reason = typeof rec.reason === 'string' ? rec.reason.trim() : ''
    if (!targetName || !reason) continue
    out.push({
      targetId,
      targetName,
      reason,
      official: rec.official === true,
    })
  }
  return out.length > 0 ? out : undefined
}

/**
 * Convert a `MakerDraft` into a Townsquare / 集石 compatible JSON array `[_meta, ...roles]`.
 * Preserves custom role fields (`ability`, `reminders`, `firstNight`, `otherNight`, `setup`, `jinxes`, `image`).
 */
export function exportMakerDraftToTownsquareJson(draft: Pick<MakerDraft, 'title' | 'author' | 'version' | 'logoUrl' | 'almanacUrl' | 'subtitle' | 'roles'>): string {
  const meta: Record<string, unknown> = {
    id: '_meta',
    name: draft.title || '未命名剧本',
  }
  if (draft.author.trim()) meta.author = draft.author.trim()
  if (draft.version?.trim()) meta.version = draft.version.trim()
  if (draft.logoUrl.trim()) meta.logo = draft.logoUrl.trim()
  if (draft.almanacUrl.trim()) meta.almanac = draft.almanacUrl.trim()
  if (draft.subtitle.trim()) meta.subtitle = draft.subtitle.trim()

  const payload: unknown[] = [meta]
  for (const role of draft.roles) {
    const hasCustomFields =
      role.isCustom ||
      Boolean(role.imageDataUrl) ||
      Boolean(role.jinxes && role.jinxes.length > 0) ||
      Boolean(role.setup) ||
      Boolean(role.firstNightReminder) ||
      Boolean(role.otherNightReminder)

    if (!hasCustomFields && !role.isCustom) {
      const obj: Record<string, unknown> = {
        id: role.id,
        name: role.name,
        team: role.team === 'traveler' ? 'traveller' : role.team,
        ability: role.ability,
      }
      if (role.imageUrl) obj.image = role.imageUrl
      if (role.firstNight) obj.firstNight = role.firstNight
      if (role.otherNight) obj.otherNight = role.otherNight
      if (role.reminders && role.reminders.length > 0) obj.reminders = role.reminders
      payload.push(obj)
      continue
    }

    const obj: Record<string, unknown> = {
      id: role.id,
      name: role.name,
      team: role.team === 'traveler' ? 'traveller' : role.team,
      ability: role.ability,
    }
    if (role.setup) obj.setup = true
    if (role.imageDataUrl) {
      obj.image = role.imageDataUrl
    } else if (role.imageUrl) {
      obj.image = role.imageUrl
    }
    if (role.firstNight && role.firstNight > 0) obj.firstNight = role.firstNight
    if (role.firstNightReminder) obj.firstNightReminder = role.firstNightReminder
    if (role.otherNight && role.otherNight > 0) obj.otherNight = role.otherNight
    if (role.otherNightReminder) obj.otherNightReminder = role.otherNightReminder
    if (role.reminders && role.reminders.length > 0) obj.reminders = role.reminders
    if (role.jinxes && role.jinxes.length > 0) {
      obj.jinxes = role.jinxes.map((j) => ({
        id: j.targetId ?? j.targetName,
        targetName: j.targetName,
        reason: j.reason,
        ...(j.official ? { official: true } : {}),
      }))
    }
    payload.push(obj)
  }

  return JSON.stringify(payload, null, 2)
}

/**
 * Import Townsquare / 集石 script JSON into `MakerDraft` metadata + role list.
 */
export function parseTownsquareToMakerDraftFields(
  rawJson: string,
  catalogLookup?: (id: string) => MakerRoleItem | undefined,
): {
  title: string
  subtitle: string
  author: string
  version: string
  logoUrl: string
  almanacUrl: string
  roles: MakerRoleItem[]
} {
  const parsedRaw = JSON.parse(rawJson) as unknown
  const arr = Array.isArray(parsedRaw) ? parsedRaw : null
  const outcome = parseTownsquareScript(parsedRaw)
  if (!outcome.ok) {
    throw new Error(outcome.errors.join('；') || '剧本 JSON 解析失败')
  }
  const snapshot: ScriptSnapshot = outcome.snapshot

  const rawById = new Map<string, Record<string, unknown>>()
  let metaRaw: Record<string, unknown> = {}
  if (arr) {
    for (const entry of arr) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const rec = entry as Record<string, unknown>
        if (rec.id === '_meta') {
          metaRaw = rec
        } else if (typeof rec.id === 'string') {
          rawById.set(rec.id.toLowerCase(), rec)
        }
      }
    }
  }

  const roles: MakerRoleItem[] = snapshot.roles.map((r) => {
    const rawObj = rawById.get(r.id.toLowerCase()) ?? (r.raw as Record<string, unknown> | undefined) ?? {}
    const cat = catalogLookup?.(r.id)
    const team = normalizeTeam(rawObj.team ?? (r.faction !== 'unknown' ? r.faction : cat?.team ?? 'townsfolk'))
    const rawImage = typeof rawObj.image === 'string'
      ? rawObj.image
      : Array.isArray(rawObj.image) && typeof rawObj.image[0] === 'string'
        ? rawObj.image[0]
        : ''
    const isDataUrl = rawImage.startsWith('data:image/')
    return {
      id: r.id,
      name: r.name || cat?.name || r.id,
      enName: cat?.enName,
      team,
      edition: cat?.edition,
      ability: r.ability || (typeof rawObj.ability === 'string' ? rawObj.ability : '') || cat?.ability || '',
      setup: Boolean(rawObj.setup),
      imageUrl: isDataUrl ? cat?.imageUrl : (rawImage || r.imageUrl || cat?.imageUrl),
      imageDataUrl: isDataUrl ? rawImage : undefined,
      firstNight: typeof rawObj.firstNight === 'number' ? rawObj.firstNight : (r.firstNight ?? cat?.firstNight ?? 0),
      firstNightReminder: typeof rawObj.firstNightReminder === 'string' ? rawObj.firstNightReminder : cat?.firstNightReminder,
      otherNight: typeof rawObj.otherNight === 'number' ? rawObj.otherNight : (r.otherNight ?? cat?.otherNight ?? 0),
      otherNightReminder: typeof rawObj.otherNightReminder === 'string' ? rawObj.otherNightReminder : cat?.otherNightReminder,
      reminders: r.reminders && r.reminders.length > 0 ? [...r.reminders] : cat?.reminders,
      jinxes: parseJinxesField(rawObj.jinxes),
      isCustom: !cat || Boolean(rawObj.ability && rawObj.ability !== cat.ability),
    }
  })

  return {
    title: snapshot.name || (typeof metaRaw.name === 'string' ? metaRaw.name : '未命名剧本'),
    subtitle: typeof metaRaw.subtitle === 'string' ? metaRaw.subtitle : '',
    author: snapshot.author || (typeof metaRaw.author === 'string' ? metaRaw.author : ''),
    version: typeof metaRaw.version === 'string' ? metaRaw.version : '',
    logoUrl: snapshot.logoUrl || (typeof metaRaw.logo === 'string' ? metaRaw.logo : ''),
    almanacUrl: typeof metaRaw.almanac === 'string' ? metaRaw.almanac : '',
    roles,
  }
}

/** Parse an uploaded JSON role pack (array of roles or `{ name?, roles: [...] }`). */
export function parseRolePackJson(
  rawJson: string,
  packNameFallback = '拓展角色包',
): { name: string; description: string; roles: MakerRoleItem[] } {
  const parsed = JSON.parse(rawJson) as unknown
  const isWrapped = Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed))
  const obj = isWrapped ? (parsed as Record<string, unknown>) : {}
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(obj.roles)
      ? obj.roles
      : null
  if (!list) {
    throw new Error('角色包 JSON 须为数组或包含 roles 数组的对象')
  }

  const roles: MakerRoleItem[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    if (rec.id === '_meta') continue
    const name = typeof rec.name === 'string' ? rec.name.trim() : ''
    if (!name) continue
    const rawImage = typeof rec.image === 'string'
      ? rec.image
      : typeof rec.imageUrl === 'string'
        ? rec.imageUrl
        : Array.isArray(rec.image) && typeof rec.image[0] === 'string'
          ? rec.image[0]
          : ''
    const isDataUrl = rawImage.startsWith('data:image/')
    roles.push({
      id: normalizeRoleId(rec.id, name),
      name,
      enName: typeof rec.enName === 'string' ? rec.enName : undefined,
      team: normalizeTeam(rec.team ?? rec.faction),
      edition: typeof rec.edition === 'string' ? rec.edition : undefined,
      ability: typeof rec.ability === 'string' ? rec.ability.trim() : '',
      setup: Boolean(rec.setup),
      imageUrl: isDataUrl ? undefined : (rawImage || undefined),
      imageDataUrl: isDataUrl ? rawImage : undefined,
      firstNight: typeof rec.firstNight === 'number' ? rec.firstNight : 0,
      firstNightReminder: typeof rec.firstNightReminder === 'string' ? rec.firstNightReminder : undefined,
      otherNight: typeof rec.otherNight === 'number' ? rec.otherNight : 0,
      otherNightReminder: typeof rec.otherNightReminder === 'string' ? rec.otherNightReminder : undefined,
      reminders: Array.isArray(rec.reminders)
        ? rec.reminders.filter((x): x is string => typeof x === 'string')
        : undefined,
      jinxes: parseJinxesField(rec.jinxes),
      isCustom: true,
      sourcePack: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : packNameFallback,
    })
  }

  if (roles.length === 0) {
    throw new Error('未在 JSON 中解析到有效角色')
  }

  return {
    name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : packNameFallback,
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    roles,
  }
}

export function createEmptyMakerDraft(title = '未命名剧本', id?: string): MakerDraft {
  const now = new Date().toISOString()
  return {
    id: id ?? `draft_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    subtitle: '',
    author: '',
    version: '',
    logoUrl: '',
    almanacUrl: '',
    playerCountLabel: '7-15人',
    roles: [],
    design: JSON.parse(JSON.stringify(DEFAULT_MAKER_DESIGN)),
    createdAt: now,
    updatedAt: now,
  }
}
