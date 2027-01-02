export type AdminSectionId =
  | 'overview'
  | 'maintenance'
  | 'backups'
  | 'mobile-app'
  | 'announcements'
  | 'feedback'
  | 'accounts'
  | 'comments'
  | 'maker'

export type AdminNavGroupId = 'ops' | 'content'

export type AdminAccountsSubTab = 'users' | 'groups' | 'invites' | 'shares'

export interface AdminNavItem {
  id: AdminSectionId
  group: AdminNavGroupId
  path: string
}

export const ADMIN_NAV_GROUPS: readonly AdminNavGroupId[] = ['ops', 'content']

export const ADMIN_NAV_ITEMS: readonly AdminNavItem[] = [
  { id: 'overview', group: 'ops', path: '/admin/overview' },
  { id: 'maintenance', group: 'ops', path: '/admin/maintenance' },
  { id: 'backups', group: 'ops', path: '/admin/backups' },
  { id: 'mobile-app', group: 'ops', path: '/admin/mobile-app' },
  { id: 'announcements', group: 'content', path: '/admin/announcements' },
  { id: 'feedback', group: 'content', path: '/admin/feedback' },
  { id: 'accounts', group: 'content', path: '/admin/accounts' },
  { id: 'comments', group: 'content', path: '/admin/comments' },
  { id: 'maker', group: 'content', path: '/admin/maker' },
]

export const ADMIN_ACCOUNTS_SUB_TABS: readonly AdminAccountsSubTab[] = [
  'users',
  'groups',
  'invites',
  'shares',
]

export const ADMIN_MOBILE_PRIMARY_SECTIONS: readonly AdminSectionId[] = [
  'overview',
  'feedback',
  'maintenance',
]

const MOBILE_MORE_SECTION_SET: ReadonlySet<AdminSectionId> = new Set([
  'backups',
  'mobile-app',
  'announcements',
  'accounts',
  'comments',
  'maker',
])

/** Return true when the active section lives under the mobile "More" drawer tab. */
export function isMobileMoreSection(section: AdminSectionId): boolean {
  return MOBILE_MORE_SECTION_SET.has(section)
}

const SECTION_SET: ReadonlySet<string> = new Set(
  ADMIN_NAV_ITEMS.map((item) => item.id),
)

const ACCOUNTS_SUB_TAB_SET: ReadonlySet<string> = new Set(
  ADMIN_ACCOUNTS_SUB_TABS,
)

/** Resolve an active admin module from a router pathname (returns null for bare `/admin` or unknown paths). */
export function resolveAdminSectionFromPath(
  pathname: string,
): AdminSectionId | null {
  const clean = pathname.split(/[?#]/, 1)[0]?.replace(/\/+$/, '') ?? ''
  const match = clean.match(/(?:^|\/)admin\/([^/]+)$/)
  if (!match) return null
  const segment = match[1]
  if (segment && SECTION_SET.has(segment)) {
    return segment as AdminSectionId
  }
  return null
}

/** Normalize `?sub=` query parameter on `/admin/accounts`. */
export function resolveAccountsSubTab(
  raw: string | null | undefined,
): AdminAccountsSubTab {
  if (raw && ACCOUNTS_SUB_TAB_SET.has(raw)) {
    return raw as AdminAccountsSubTab
  }
  return 'users'
}

/** Format server uptime in seconds to a compact localized duration string. */
export function formatUptimeDuration(
  uptimeSec: number | null | undefined,
  locale: string,
): string {
  if (
    uptimeSec === null ||
    uptimeSec === undefined ||
    !Number.isFinite(uptimeSec) ||
    uptimeSec < 0
  ) {
    return '—'
  }
  const isEn = locale.toLowerCase().startsWith('en')
  const totalSec = Math.floor(uptimeSec)
  if (totalSec < 60) {
    return isEn ? '< 1m' : '不到 1 分钟'
  }
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)

  if (days > 0) {
    if (hours > 0) {
      return isEn ? `${days}d ${hours}h` : `${days} 天 ${hours} 小时`
    }
    return isEn ? `${days}d` : `${days} 天`
  }
  if (hours > 0) {
    if (minutes > 0) {
      return isEn ? `${hours}h ${minutes}m` : `${hours} 小时 ${minutes} 分钟`
    }
    return isEn ? `${hours}h` : `${hours} 小时`
  }
  return isEn ? `${minutes}m` : `${minutes} 分钟`
}
