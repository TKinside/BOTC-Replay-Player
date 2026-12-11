import { afterEach, describe, expect, it } from 'vitest'
import { setAppLocale } from '@/i18n'
import {
  describePlayerNameFormat,
  formatNumberedPlayerName,
  generateNumberedPlayerNames,
  MAX_PLAYER_NAME_AFFIX_LENGTH,
  MAX_QUICK_ADD_BATCH,
  nextNumberedPlayerName,
  previewPlayerNames,
} from './quickAddPlayers'

describe('quickAddPlayers', () => {
  it('starts from 1号玩家 on an empty table', () => {
    expect(nextNumberedPlayerName([])).toBe('1号玩家')
    expect(generateNumberedPlayerNames([], 3)).toEqual([
      '1号玩家',
      '2号玩家',
      '3号玩家',
    ])
  })

  it('continues from existing player count when custom nicknames are present', () => {
    expect(nextNumberedPlayerName(['阿徒', '小果'])).toBe('3号玩家')
    expect(generateNumberedPlayerNames(['阿徒', '小果'], 2)).toEqual([
      '3号玩家',
      '4号玩家',
    ])
  })

  it('avoids collisions when earlier numbered seats were removed', () => {
    expect(generateNumberedPlayerNames(['1号玩家', '5号玩家'], 2)).toEqual([
      '6号玩家',
      '7号玩家',
    ])
  })

  it('handles zero, negative, non-finite, and oversized batch counts safely', () => {
    expect(generateNumberedPlayerNames([], 0)).toEqual([])
    expect(generateNumberedPlayerNames([], -3)).toEqual([])
    expect(generateNumberedPlayerNames([], Number.NaN)).toEqual([])
    expect(generateNumberedPlayerNames([], 99)).toHaveLength(MAX_QUICK_ADD_BATCH)
  })

  it('supports x-hao, player-x, and custom prefix/suffix naming templates', () => {
    expect(previewPlayerNames({ template: 'x-hao' }, 3)).toEqual([
      '1号',
      '2号',
      '3号',
    ])
    expect(previewPlayerNames({ template: 'player-x' }, 3)).toEqual([
      '玩家1',
      '玩家2',
      '玩家3',
    ])
    expect(
      previewPlayerNames({ template: 'custom', prefix: '座位', suffix: '' }, 3),
    ).toEqual(['座位1', '座位2', '座位3'])
    expect(
      formatNumberedPlayerName(4, { template: 'custom', prefix: 'P', suffix: '位' }),
    ).toBe('P4位')
    expect(
      describePlayerNameFormat({ template: 'custom', prefix: '座位', suffix: '' }),
    ).toBe('座位X')
    // Both affixes empty falls back safely to X号玩家
    expect(
      previewPlayerNames({ template: 'custom', prefix: '  ', suffix: '' }, 2),
    ).toEqual(['1号玩家', '2号玩家'])

    // Collision avoidance & affix truncation under custom template
    expect(
      generateNumberedPlayerNames(['座位1', '座位4'], 2, {
        template: 'custom',
        prefix: '座位',
        suffix: '',
      }),
    ).toEqual(['座位5', '座位6'])
    expect(
      formatNumberedPlayerName(1, {
        template: 'custom',
        prefix: 'A'.repeat(20),
        suffix: '',
      }),
    ).toBe(`${'A'.repeat(MAX_PLAYER_NAME_AFFIX_LENGTH)}1`)
  })
})

describe('quickAddPlayers English mode', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('generates Player X / Seat X / #X names and avoids collisions when locale is en', () => {
    setAppLocale('en', { persist: false })
    expect(nextNumberedPlayerName([])).toBe('Player 1')
    expect(generateNumberedPlayerNames([], 3)).toEqual([
      'Player 1',
      'Player 2',
      'Player 3',
    ])
    expect(generateNumberedPlayerNames(['Player 1', 'Player 5'], 2)).toEqual([
      'Player 6',
      'Player 7',
    ])
    expect(previewPlayerNames({ template: 'player-x' }, 2)).toEqual([
      'Seat 1',
      'Seat 2',
    ])
    expect(previewPlayerNames({ template: 'x-hao' }, 2)).toEqual(['#1', '#2'])
    expect(describePlayerNameFormat({ template: 'player-x' })).toBe('Seat X')
  })
})
