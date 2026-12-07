import { afterEach, describe, expect, it } from 'vitest'
import type { AnnouncementItem } from '@/lib/announcementContent'
import {
  ANNOUNCEMENT_DISMISSED_BANNER_STORAGE_KEY,
  ANNOUNCEMENT_READ_STORAGE_KEY,
  countUnreadAnnouncements,
  dismissBannerId,
  loadDismissedBannerIds,
  loadReadAnnouncementIds,
  markAnnouncementsRead,
  pickActiveBanner,
} from './announcementReadState'

function makeItem(
  id: string,
  overrides?: Partial<AnnouncementItem>,
): AnnouncementItem {
  return {
    id,
    title: `标题-${id}`,
    kind: 'notice',
    version: null,
    showBanner: false,
    pinned: false,
    status: 'published',
    startsAt: null,
    endsAt: null,
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
    body: { type: 'doc', content: [] },
    ...overrides,
  }
}

const originalStorageDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'localStorage',
)

afterEach(() => {
  if (originalStorageDescriptor) {
    Object.defineProperty(globalThis, 'localStorage', originalStorageDescriptor)
  } else {
    delete (globalThis as { localStorage?: unknown }).localStorage
  }
})

describe('announcementReadState storage & helpers', () => {
  it('silently falls back when localStorage is unavailable or throws', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage
    expect(loadReadAnnouncementIds().size).toBe(0)
    expect(loadDismissedBannerIds().size).toBe(0)
    expect(markAnnouncementsRead(['a1']).has('a1')).toBe(true)

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem() {
          throw new Error('SecurityError')
        },
        setItem() {
          throw new Error('QuotaExceededError')
        },
      },
    })
    expect(loadReadAnnouncementIds().size).toBe(0)
    expect(dismissBannerId('b1').has('b1')).toBe(true)
  })

  it('persists read and dismissed banner IDs cleanly in localStorage', () => {
    const backing = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => backing.get(k) ?? null,
        setItem: (k: string, v: string) => {
          backing.set(k, v)
        },
      },
    })

    markAnnouncementsRead(['a1', 'a2'])
    expect(loadReadAnnouncementIds()).toEqual(new Set(['a1', 'a2']))
    expect(backing.has(ANNOUNCEMENT_READ_STORAGE_KEY)).toBe(true)

    dismissBannerId('b1')
    expect(loadDismissedBannerIds()).toEqual(new Set(['b1']))
    expect(backing.has(ANNOUNCEMENT_DISMISSED_BANNER_STORAGE_KEY)).toBe(true)

    const items = [
      makeItem('b1', { showBanner: true }),
      makeItem('b2', { showBanner: true }),
      makeItem('a1'),
    ]
    expect(countUnreadAnnouncements(items, loadReadAnnouncementIds())).toBe(2)
    expect(pickActiveBanner(items, loadDismissedBannerIds())?.id).toBe('b2')
  })
})
