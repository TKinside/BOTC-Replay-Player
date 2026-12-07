import type { AnnouncementItem } from '@/lib/announcementContent'

export const ANNOUNCEMENT_READ_STORAGE_KEY = 'botc:announcements:read:v1'
export const ANNOUNCEMENT_DISMISSED_BANNER_STORAGE_KEY =
  'botc:announcements:dismissed-banners:v1'

const MAX_STORED_IDS = 200

function readIdSet(key: string): Set<string> {
  if (typeof localStorage === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return new Set()
    const validIds = parsed.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0,
    )
    return new Set(validIds.slice(-MAX_STORED_IDS))
  } catch {
    return new Set()
  }
}

function writeIdSet(key: string, ids: ReadonlySet<string>): void {
  if (typeof localStorage === 'undefined') return
  try {
    const compact = Array.from(ids).slice(-MAX_STORED_IDS)
    localStorage.setItem(key, JSON.stringify(compact))
  } catch {
    // Ignore storage quota or private-mode security errors
  }
}

export function loadReadAnnouncementIds(): Set<string> {
  return readIdSet(ANNOUNCEMENT_READ_STORAGE_KEY)
}

export function saveReadAnnouncementIds(ids: ReadonlySet<string>): void {
  writeIdSet(ANNOUNCEMENT_READ_STORAGE_KEY, ids)
}

export function markAnnouncementsRead(
  ids: Iterable<string>,
  existing: ReadonlySet<string> = loadReadAnnouncementIds(),
): Set<string> {
  const next = new Set(existing)
  for (const id of ids) {
    if (typeof id === 'string' && id.trim().length > 0) {
      next.add(id)
    }
  }
  saveReadAnnouncementIds(next)
  return next
}

export function loadDismissedBannerIds(): Set<string> {
  return readIdSet(ANNOUNCEMENT_DISMISSED_BANNER_STORAGE_KEY)
}

export function saveDismissedBannerIds(ids: ReadonlySet<string>): void {
  writeIdSet(ANNOUNCEMENT_DISMISSED_BANNER_STORAGE_KEY, ids)
}

export function dismissBannerId(
  id: string,
  existing: ReadonlySet<string> = loadDismissedBannerIds(),
): Set<string> {
  const next = new Set(existing)
  if (typeof id === 'string' && id.trim().length > 0) {
    next.add(id)
  }
  saveDismissedBannerIds(next)
  return next
}

export function countUnreadAnnouncements(
  items: readonly Pick<AnnouncementItem, 'id'>[],
  readIds: ReadonlySet<string>,
): number {
  let unread = 0
  for (const item of items) {
    if (!readIds.has(item.id)) unread += 1
  }
  return unread
}

export function pickActiveBanner(
  items: readonly AnnouncementItem[],
  dismissedIds: ReadonlySet<string>,
): AnnouncementItem | null {
  for (const item of items) {
    if (item.showBanner && !dismissedIds.has(item.id)) {
      return item
    }
  }
  return null
}
