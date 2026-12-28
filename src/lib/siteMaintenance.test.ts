import { describe, expect, it } from 'vitest'
import {
  formatMaintenanceEta,
  isFullSiteShutdown,
  isMaintenanceBlocking,
  isMaintenanceOverdue,
  parseSiteMaintenance,
  shouldShowMaintenanceNotice,
} from './siteMaintenance'

describe('siteMaintenance', () => {
  it('parses valid maintenance state, defaults missing mode to cloud, and rejects malformed payloads', () => {
    expect(parseSiteMaintenance(null)).toBeNull()
    expect(parseSiteMaintenance({})).toBeNull()
    expect(parseSiteMaintenance({ startedAt: '' })).toBeNull()

    expect(
      parseSiteMaintenance({
        message: '  升级中  ',
        expectedEndAt: '2026-12-24T04:00:00.000Z',
        startedAt: '2026-12-24T01:00:00.000Z',
        bypass: true,
      }),
    ).toEqual({
      mode: 'cloud',
      message: '升级中',
      expectedEndAt: '2026-12-24T04:00:00.000Z',
      startedAt: '2026-12-24T01:00:00.000Z',
      bypass: true,
    })

    expect(
      parseSiteMaintenance({
        mode: 'full',
        message: 123,
        expectedEndAt: 'invalid',
        startedAt: '2026-12-24T01:00:00.000Z',
      }),
    ).toEqual({
      mode: 'full',
      message: '',
      expectedEndAt: null,
      startedAt: '2026-12-24T01:00:00.000Z',
      bypass: false,
    })
  })

  it('determines blocking, full-shutdown, overdue, and one-time notice visibility', () => {
    const active = {
      mode: 'cloud' as const,
      message: '数据库迁移',
      expectedEndAt: '2026-12-24T03:00:00.000Z',
      startedAt: '2026-12-24T01:00:00.000Z',
      bypass: false,
    }
    const fullShutdown = { ...active, mode: 'full' as const }
    const fullBypassed = { ...fullShutdown, bypass: true }
    const bypassed = { ...active, bypass: true }

    expect(isMaintenanceBlocking(null)).toBe(false)
    expect(isMaintenanceBlocking(bypassed)).toBe(false)
    expect(isMaintenanceBlocking(active)).toBe(true)

    expect(isFullSiteShutdown(null)).toBe(false)
    expect(isFullSiteShutdown(active)).toBe(false)
    expect(isFullSiteShutdown(fullBypassed)).toBe(false)
    expect(isFullSiteShutdown(fullShutdown)).toBe(true)

    expect(isMaintenanceOverdue(active, Date.parse('2026-12-24T02:59:59.000Z'))).toBe(false)
    expect(isMaintenanceOverdue(active, Date.parse('2026-12-24T03:00:01.000Z'))).toBe(true)
    expect(isMaintenanceOverdue({ ...active, expectedEndAt: null }, Date.now())).toBe(false)

    expect(shouldShowMaintenanceNotice(active, null)).toBe(true)
    expect(shouldShowMaintenanceNotice(active, '2026-12-20T00:00:00.000Z')).toBe(true)
    expect(shouldShowMaintenanceNotice(active, active.startedAt)).toBe(false)
    expect(shouldShowMaintenanceNotice(bypassed, null)).toBe(false)
  })

  it('formats same-day ETA as HH:mm and cross-day ETA with month/day', () => {
    const now = new Date(2026, 11, 24, 9, 0, 0).getTime()
    const sameDay = new Date(2026, 11, 24, 14, 5, 0).toISOString()
    const nextDay = new Date(2026, 11, 25, 8, 30, 0).toISOString()

    expect(formatMaintenanceEta(sameDay, 'zh-CN', now)).toBe('14:05')
    expect(formatMaintenanceEta(nextDay, 'zh-CN', now)).toContain('12')
    expect(formatMaintenanceEta(nextDay, 'zh-CN', now)).toContain('25')
    expect(formatMaintenanceEta(nextDay, 'zh-CN', now)).toContain('08:30')
    expect(formatMaintenanceEta(null, 'zh-CN', now)).toBeNull()
  })
})
