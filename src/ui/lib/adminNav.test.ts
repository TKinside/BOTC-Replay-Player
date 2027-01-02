import { describe, expect, it } from 'vitest'
import {
  ADMIN_ACCOUNTS_SUB_TABS,
  ADMIN_MOBILE_PRIMARY_SECTIONS,
  ADMIN_NAV_ITEMS,
  formatUptimeDuration,
  isMobileMoreSection,
  resolveAccountsSubTab,
  resolveAdminSectionFromPath,
} from './adminNav'

describe('src/ui/lib/adminNav', () => {
  it('exposes all seven primary admin modules across two groups', () => {
    expect(ADMIN_NAV_ITEMS.map((i) => i.id)).toEqual([
      'overview',
      'maintenance',
      'backups',
      'mobile-app',
      'announcements',
      'feedback',
      'accounts',
      'comments',
      'maker',
    ])
    expect(ADMIN_NAV_ITEMS.filter((i) => i.group === 'ops')).toHaveLength(4)
    expect(ADMIN_NAV_ITEMS.filter((i) => i.group === 'content')).toHaveLength(5)
    expect(ADMIN_ACCOUNTS_SUB_TABS).toEqual(['users', 'groups', 'invites', 'shares'])
    expect(ADMIN_MOBILE_PRIMARY_SECTIONS).toEqual([
      'overview',
      'feedback',
      'maintenance',
    ])
  })

  it('classifies mobile more-drawer sections accurately', () => {
    expect(isMobileMoreSection('overview')).toBe(false)
    expect(isMobileMoreSection('feedback')).toBe(false)
    expect(isMobileMoreSection('maintenance')).toBe(false)
    expect(isMobileMoreSection('backups')).toBe(true)
    expect(isMobileMoreSection('mobile-app')).toBe(true)
    expect(isMobileMoreSection('announcements')).toBe(true)
    expect(isMobileMoreSection('accounts')).toBe(true)
    expect(isMobileMoreSection('comments')).toBe(true)
    expect(isMobileMoreSection('maker')).toBe(true)
  })

  it('resolves section IDs from router pathnames safely', () => {
    expect(resolveAdminSectionFromPath('/admin')).toBeNull()
    expect(resolveAdminSectionFromPath('/admin/')).toBeNull()
    expect(resolveAdminSectionFromPath('/admin/overview')).toBe('overview')
    expect(resolveAdminSectionFromPath('/admin/maintenance/')).toBe('maintenance')
    expect(resolveAdminSectionFromPath('/admin/mobile-app')).toBe('mobile-app')
    expect(resolveAdminSectionFromPath('/admin/accounts?sub=groups')).toBe('accounts')
    expect(resolveAdminSectionFromPath('/admin/comments')).toBe('comments')
    expect(resolveAdminSectionFromPath('/botc/admin/backups#top')).toBe('backups')
    expect(resolveAdminSectionFromPath('/admin/unknown')).toBeNull()
  })

  it('normalizes accounts sub-tab query parameter', () => {
    expect(resolveAccountsSubTab('users')).toBe('users')
    expect(resolveAccountsSubTab('groups')).toBe('groups')
    expect(resolveAccountsSubTab('invites')).toBe('invites')
    expect(resolveAccountsSubTab('shares')).toBe('shares')
    expect(resolveAccountsSubTab('invalid')).toBe('users')
    expect(resolveAccountsSubTab(null)).toBe('users')
    expect(resolveAccountsSubTab(undefined)).toBe('users')
  })

  it('formats uptime durations in zh-CN and en', () => {
    expect(formatUptimeDuration(null, 'zh-CN')).toBe('—')
    expect(formatUptimeDuration(-10, 'en')).toBe('—')
    expect(formatUptimeDuration(42, 'zh-CN')).toBe('不到 1 分钟')
    expect(formatUptimeDuration(42, 'en')).toBe('< 1m')
    expect(formatUptimeDuration(720, 'zh-CN')).toBe('12 分钟')
    expect(formatUptimeDuration(720, 'en')).toBe('12m')
    expect(formatUptimeDuration(3 * 3600 + 15 * 60, 'zh-CN')).toBe('3 小时 15 分钟')
    expect(formatUptimeDuration(3 * 3600, 'en')).toBe('3h')
    expect(formatUptimeDuration(2 * 86400 + 5 * 3600, 'zh-CN')).toBe('2 天 5 小时')
    expect(formatUptimeDuration(2 * 86400, 'en')).toBe('2d')
  })
})
