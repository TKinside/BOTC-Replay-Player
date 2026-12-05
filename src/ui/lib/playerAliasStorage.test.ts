import { describe, expect, it } from 'vitest'
import {
  normalizePlayerNameKey,
  resolveCanonicalPlayerName,
  sanitizeAliasMap,
} from './playerAliasStorage'

describe('playerAliasStorage', () => {
  it('normalizes trimmed case-insensitive keys', () => {
    expect(normalizePlayerNameKey('  Alice  ')).toBe('alice')
  })

  it('flattens transitive chains and rejects self-loops or cycles', () => {
    const cleaned = sanitizeAliasMap({
      ' 老王 ': '小王',
      小王: '大王',
      Self: 'self',
      A: 'B',
      B: 'A',
      BlankTarget: '   ',
    })

    expect(cleaned).toEqual({
      老王: '大王',
      小王: '大王',
    })
  })

  it('resolves canonical key and display name consistently', () => {
    const aliasMap = sanitizeAliasMap({ 阿徒1号: '阿徒' })
    expect(resolveCanonicalPlayerName('  阿徒1号 ', aliasMap)).toEqual({
      key: '阿徒',
      displayName: '阿徒',
    })
    expect(resolveCanonicalPlayerName('ALICE', {})).toEqual({
      key: 'alice',
      displayName: 'ALICE',
    })
  })
})
