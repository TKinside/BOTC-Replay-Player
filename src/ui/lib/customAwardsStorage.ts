import type { AwardIconId, AwardToneId, CustomAwardDef } from '@/domain'
import {
  isAwardIconId,
  MAX_CUSTOM_AWARDS,
  normalizeAwardDescription,
  normalizeAwardName,
  normalizeAwardTone,
  sanitizeCustomAwardDefs,
} from '@/lib/customAwards'

export const CUSTOM_AWARDS_STORAGE_KEY = 'botc:custom-awards-v1'
export const CUSTOM_AWARDS_CHANGE_EVENT = 'botc:custom-awards-change'

function emitCustomAwardsChange(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(CUSTOM_AWARDS_CHANGE_EVENT))
}

export function loadCustomAwards(): CustomAwardDef[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(CUSTOM_AWARDS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return sanitizeCustomAwardDefs(parsed)
  } catch {
    return []
  }
}

export function saveCustomAwards(awards: readonly CustomAwardDef[]): CustomAwardDef[] {
  const clean = sanitizeCustomAwardDefs(awards)
  if (typeof window !== 'undefined') {
    try {
      if (clean.length === 0) {
        window.localStorage.removeItem(CUSTOM_AWARDS_STORAGE_KEY)
      } else {
        window.localStorage.setItem(CUSTOM_AWARDS_STORAGE_KEY, JSON.stringify(clean))
      }
      emitCustomAwardsChange()
    } catch {
      // Ignore storage quota / private mode failures cleanly
    }
  }
  return clean
}

export function createCustomAwardDef(input: {
  name: string
  tone: AwardToneId
  icon?: AwardIconId
  description?: string
}): CustomAwardDef | null {
  const name = normalizeAwardName(input.name)
  if (!name) return null
  const existing = loadCustomAwards()
  if (existing.length >= MAX_CUSTOM_AWARDS) return null
  const now = new Date().toISOString()
  const description = normalizeAwardDescription(input.description)
  const icon = isAwardIconId(input.icon) ? input.icon : undefined
  const created: CustomAwardDef = {
    id: `award-${crypto.randomUUID()}`,
    name,
    tone: normalizeAwardTone(input.tone),
    ...(icon ? { icon } : {}),
    ...(description ? { description } : {}),
    createdAt: now,
    updatedAt: now,
  }
  saveCustomAwards([...existing, created])
  return created
}

export function updateCustomAwardDef(
  id: string,
  patch: {
    name?: string
    tone?: AwardToneId
    icon?: AwardIconId
    description?: string
  },
): CustomAwardDef[] {
  const existing = loadCustomAwards()
  const now = new Date().toISOString()
  let changed = false
  const next = existing.map((item) => {
    if (item.id !== id) return item
    const name = patch.name !== undefined ? normalizeAwardName(patch.name) : item.name
    if (!name) return item
    const tone = patch.tone !== undefined ? normalizeAwardTone(patch.tone) : item.tone
    const icon =
      patch.icon !== undefined
        ? isAwardIconId(patch.icon)
          ? patch.icon
          : undefined
        : item.icon
    const description =
      patch.description !== undefined
        ? normalizeAwardDescription(patch.description)
        : item.description
    changed = true
    return {
      ...item,
      name,
      tone,
      ...(icon ? { icon } : { icon: undefined }),
      ...(description ? { description } : { description: undefined }),
      updatedAt: now,
    }
  })
  return changed ? saveCustomAwards(next) : existing
}

export function deleteCustomAwardDef(id: string): CustomAwardDef[] {
  const existing = loadCustomAwards()
  const next = existing.filter((item) => item.id !== id)
  return next.length === existing.length ? existing : saveCustomAwards(next)
}

export function moveCustomAwardDef(id: string, delta: -1 | 1): CustomAwardDef[] {
  const existing = loadCustomAwards()
  const idx = existing.findIndex((item) => item.id === id)
  const target = idx + delta
  if (idx < 0 || target < 0 || target >= existing.length) return existing
  const next = existing.slice()
  const [moved] = next.splice(idx, 1)
  next.splice(target, 0, moved!)
  return saveCustomAwards(next)
}
