import { describe, expect, it } from 'vitest'
import {
  buildProfilePath,
  buildSharePath,
  computeWinRatePercent,
  extractAvatarMonogram,
  filterProfileMatches,
  filterProfileScripts,
  formatShareExpiry,
  isShareActive,
  isValidSharePasscode,
  normalizeSharePasscode,
  type PublicProfileMatchSummary,
  type PublicProfileScriptSummary,
} from './socialContent'

describe('socialContent', () => {
  it('builds canonical profile and share paths', () => {
    expect(buildProfilePath('  Alice_ST  ')).toBe('/u/alice_st')
    expect(buildProfilePath('bob-01')).toBe('/u/bob-01')
    expect(buildSharePath(' AbCdEf1234 ')).toBe('/s/AbCdEf1234')
  })

  it('normalizes and validates optional share passcodes', () => {
    expect(normalizeSharePasscode('  1234  ')).toBe('1234')
    expect(isValidSharePasscode('')).toBe(true)
    expect(isValidSharePasscode('   ')).toBe(true)
    expect(isValidSharePasscode('123')).toBe(false)
    expect(isValidSharePasscode('1234')).toBe(true)
    expect(isValidSharePasscode('a'.repeat(32))).toBe(true)
    expect(isValidSharePasscode('a'.repeat(33))).toBe(false)
  })

  it('extracts monogram crests cleanly for CJK, Latin, and fallbacks', () => {
    expect(extractAvatarMonogram('老李说书人', 'laoli')).toBe('老')
    expect(extractAvatarMonogram('Alice Stone', 'alice')).toBe('AS')
    expect(extractAvatarMonogram('alice_st', 'alice_st')).toBe('AS')
    expect(extractAvatarMonogram('Bob', 'bob')).toBe('B')
    expect(extractAvatarMonogram('', '@charlie')).toBe('C')
    expect(extractAvatarMonogram('', '')).toBe('?')
  })

  it('filters profile matches and scripts case-insensitively', () => {
    const matches: PublicProfileMatchSummary[] = [
      {
        clientId: 'm1',
        title: '周五夜车',
        scriptName: '暗流涌动',
        scriptVersion: 'v1.0',
        playerCount: 10,
        eventCount: 24,
        winner: 'good',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        clientId: 'm2',
        title: 'Clocktower Night',
        scriptName: 'Sects & Violets',
        scriptVersion: '2.1',
        playerCount: 12,
        eventCount: 31,
        winner: 'evil',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
    ]
    expect(filterProfileMatches(matches, '')).toHaveLength(2)
    expect(filterProfileMatches(matches, '暗流').map((m) => m.clientId)).toEqual(['m1'])
    expect(filterProfileMatches(matches, 'sects').map((m) => m.clientId)).toEqual(['m2'])
    expect(filterProfileMatches(matches, '2.1').map((m) => m.clientId)).toEqual(['m2'])

    const scripts: PublicProfileScriptSummary[] = [
      {
        clientId: 's1',
        name: '无序之钟',
        scriptVersion: 'v3',
        roleCount: 25,
        quickActionCount: 4,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        clientId: 's2',
        name: 'Bad Moon Rising',
        scriptVersion: '1.0',
        roleCount: 25,
        quickActionCount: 0,
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
    ]
    expect(filterProfileScripts(scripts, 'v3').map((s) => s.clientId)).toEqual(['s1'])
    expect(filterProfileScripts(scripts, 'moon').map((s) => s.clientId)).toEqual(['s2'])
  })

  it('formats share expiry labels and computes active status', () => {
    const now = Date.parse('2026-12-20T00:00:00.000Z')
    expect(formatShareExpiry(null, 'zh-CN', now)).toBe('永久有效')
    expect(formatShareExpiry(null, 'en', now)).toBe('Never expires')
    expect(formatShareExpiry('2026-12-19T23:00:00.000Z', 'zh-CN', now)).toBe('已过期')
    expect(formatShareExpiry('2026-12-20T05:00:00.000Z', 'zh-CN', now)).toBe('5 小时后过期')
    expect(formatShareExpiry('2026-12-27T00:00:00.000Z', 'zh-CN', now)).toBe('7 天后过期')
    expect(formatShareExpiry('2026-12-27T00:00:00.000Z', 'en', now)).toBe('Expires in 7d')
    expect(formatShareExpiry('invalid-date', 'zh-CN', now)).toBe('')

    expect(isShareActive({ revokedAt: null, expiresAt: null }, now)).toBe(true)
    expect(
      isShareActive({ revokedAt: '2026-12-19T00:00:00.000Z', expiresAt: null }, now),
    ).toBe(false)
    expect(
      isShareActive({ revokedAt: null, expiresAt: '2026-12-19T00:00:00.000Z' }, now),
    ).toBe(false)
    expect(
      isShareActive({ revokedAt: null, expiresAt: '2026-12-21T00:00:00.000Z' }, now),
    ).toBe(true)
  })

  it('clamps win rate percentages cleanly', () => {
    expect(computeWinRatePercent(0, 0)).toBe(0)
    expect(computeWinRatePercent(3, 4)).toBe(75)
    expect(computeWinRatePercent(10, 5)).toBe(100)
    expect(computeWinRatePercent(-2, 5)).toBe(0)
  })
})
