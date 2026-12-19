import { describe, expect, it } from 'vitest'
import {
  readMatchPlayerAwards,
  removePlayer,
  replaceMatchOpeningSetup,
  setMatchPlayerAwards,
  toggleMatchPlayerAward,
  type CustomAwardDef,
  type Match,
} from '@/domain'
import {
  mergeCustomAwardDefs,
  normalizeAwardTone,
  resolveMatchAwardDisplay,
  sanitizeCustomAwardDefs,
} from './customAwards'

function makeMatch(): Match {
  return {
    schemaVersion: 1,
    id: 'm1',
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    title: '测试局',
    script: { origin: { kind: 'official-library', editionId: 'tb' }, id: 'tb', name: '暗流涌动', roles: [] },
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: [
      { id: 'p1', seatIndex: 0, name: '小明' },
      { id: 'p2', seatIndex: 1, name: '小红' },
    ],
    phases: [{ id: 'ph1', kind: 'setup', index: 1 }],
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

describe('customAwards & match playerAwards mutations', () => {
  it('sanitizes award definitions, normalizes invalid tones, and deduplicates IDs', () => {
    const cleaned = sanitizeCustomAwardDefs([
      { id: 'a1', name: '  MVP\n超长标题超过十六个字符测试截断啦啦啦  ', tone: 'invalid', description: ' 关键发挥 ' },
      { id: 'a1', name: '重复', tone: 'crimson' },
      { id: '', name: '无ID', tone: 'sage' },
      { id: 'a2', name: '   ', tone: 'plum' },
      { id: 'a3', name: '最犯罪', tone: 'crimson' },
    ])
    expect(cleaned).toHaveLength(2)
    expect(cleaned[0]?.id).toBe('a1')
    expect(cleaned[0]?.name.length).toBeLessThanOrEqual(16)
    expect(cleaned[0]?.tone).toBe('brass')
    expect(cleaned[0]?.description).toBe('关键发挥')
    expect(cleaned[1]).toMatchObject({ id: 'a3', name: '最犯罪', tone: 'crimson' })
    expect(normalizeAwardTone('sage')).toBe('sage')
    expect(normalizeAwardTone('neon')).toBe('brass')
  })

  it('merges incoming backup awards under skip and overwrite policies', () => {
    const existing: CustomAwardDef[] = [
      { id: 'a1', name: 'MVP', tone: 'brass', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    ]
    const incoming: CustomAwardDef[] = [
      { id: 'a1', name: '全场MVP', tone: 'crystal', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z' },
      { id: 'a2', name: '最犯罪', tone: 'crimson', createdAt: '2026-02-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z' },
    ]

    const skipped = mergeCustomAwardDefs(existing, incoming, 'skip')
    expect(skipped).toMatchObject({ addedCount: 1, overwrittenCount: 0, skippedCount: 1 })
    expect(skipped.merged[0]?.name).toBe('MVP')
    expect(skipped.merged[1]?.name).toBe('最犯罪')

    const overwritten = mergeCustomAwardDefs(existing, incoming, 'overwrite')
    expect(overwritten).toMatchObject({ addedCount: 1, overwrittenCount: 1, skippedCount: 0 })
    expect(overwritten.merged[0]).toMatchObject({ name: '全场MVP', tone: 'crystal' })
  })

  it('supports ties, multi-awards per player, orphan pruning on removePlayer, and reset on opening import', () => {
    const mvp = { id: 'mvp', name: 'MVP', tone: 'brass' as const }
    const thrower = { id: 'throw', name: '最犯罪', tone: 'crimson' as const }

    let match = makeMatch()
    match = toggleMatchPlayerAward(match, { award: mvp, playerId: 'p1' })
    match = toggleMatchPlayerAward(match, { award: mvp, playerId: 'p2' })
    match = toggleMatchPlayerAward(match, { award: thrower, playerId: 'p1' })
    expect(readMatchPlayerAwards(match)).toHaveLength(3)

    // Toggle off p2's MVP
    match = toggleMatchPlayerAward(match, { award: mvp, playerId: 'p2' })
    expect(readMatchPlayerAwards(match).map((e) => `${e.awardId}:${e.playerId}`)).toEqual([
      'mvp:p1',
      'throw:p1',
    ])

    // Removing p1 prunes p1's awards and deletes empty meta key
    const afterRemove = removePlayer(match, 'p1')
    expect(readMatchPlayerAwards(afterRemove)).toEqual([])
    expect(afterRemove.meta?.playerAwards).toBeUndefined()

    // Filtering out unknown seat IDs in setMatchPlayerAwards
    const filtered = setMatchPlayerAwards(match, [
      { awardId: 'mvp', playerId: 'p1', snapshotName: 'MVP', snapshotTone: 'brass' },
      { awardId: 'mvp', playerId: 'ghost', snapshotName: 'MVP', snapshotTone: 'brass' },
    ])
    expect(readMatchPlayerAwards(filtered)).toHaveLength(1)

    // Replacing opening setup clears stale playerAwards
    const replaced = replaceMatchOpeningSetup(match, {
      players: [{ name: '新玩家1' }, { name: '新玩家2' }],
    })
    expect(readMatchPlayerAwards(replaced)).toEqual([])
  })

  it('resolves live template rename/recolor and falls back to snapshot when deleted', () => {
    const entry = {
      awardId: 'a1',
      playerId: 'p1',
      snapshotName: '旧名',
      snapshotTone: 'brass' as const,
    }
    const liveMap = new Map<string, CustomAwardDef>([
      [
        'a1',
        {
          id: 'a1',
          name: '新名',
          tone: 'crystal',
          description: '实时说明',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-02-01T00:00:00Z',
        },
      ],
    ])
    expect(resolveMatchAwardDisplay(entry, liveMap)).toEqual({
      awardId: 'a1',
      name: '新名',
      tone: 'crystal',
      description: '实时说明',
      archived: false,
    })
    expect(resolveMatchAwardDisplay(entry, new Map())).toEqual({
      awardId: 'a1',
      name: '旧名',
      tone: 'brass',
      archived: true,
    })
  })
})
