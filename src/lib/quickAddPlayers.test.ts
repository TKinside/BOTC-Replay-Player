import { describe, expect, it } from 'vitest'
import {
  generateNumberedPlayerNames,
  MAX_QUICK_ADD_BATCH,
  nextNumberedPlayerName,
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
})
