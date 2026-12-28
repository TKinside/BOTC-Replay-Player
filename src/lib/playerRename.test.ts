import { describe, expect, it } from 'vitest'
import type { Match, Player } from '@/domain'
import { SAMPLE_MATCH_META_KEY } from './sampleMatch'
import {
  normalizeRenameRules,
  planBulkPlayerRename,
  rewriteMatchPlayerMentions,
} from './playerRename'

function makeMatch(
  id: string,
  players: Array<Pick<Player, 'id' | 'name'> & { seatIndex?: number }>,
  eventTexts: string[] = [],
  options?: { title?: string; isSample?: boolean },
): Match {
  return {
    schemaVersion: 1,
    id,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    title: options?.title,
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [],
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: players.map((p, idx) => ({
      id: p.id,
      seatIndex: p.seatIndex ?? idx,
      name: p.name,
    })),
    phases: [{ id: 'n1', kind: 'night', index: 1 }],
    events: eventTexts.map((text, idx) => ({
      id: `evt-${idx + 1}`,
      typeId: 'custom',
      phaseId: 'n1',
      at: '2026-12-01T00:01:00.000Z',
      payload: {},
      text,
    })),
    perspective: 'storyteller-omniscient',
    ...(options?.isSample ? { meta: { [SAMPLE_MATCH_META_KEY]: true } } : {}),
  }
}

describe('playerRename', () => {
  it('flattens chained rules and strips self/empty/cyclic mappings', () => {
    expect(
      normalizeRenameRules({
        ' 阿徒旧号 ': '阿徒小号',
        '阿徒小号': '阿徒',
        '阿徒': '阿徒',
        '': '无效',
        '空白': '   ',
        '甲': '乙',
        '乙': '甲',
      }),
    ).toEqual({
      阿徒旧号: '阿徒',
      阿徒小号: '阿徒',
    })
  })

  it('rewrites #oldName and &oldName while preserving @#id, color tags, longer names, and bare text', () => {
    const players: Player[] = [
      { id: 'p1', seatIndex: 0, name: '阿徒小号' },
      { id: 'p2', seatIndex: 1, name: '阿徒小号2' },
      { id: 'p10', seatIndex: 2, name: '张三' },
    ]
    const renamed = new Map([['p1', '阿徒']])

    const input =
      '@#p1选择了@#p10。私聊提到#阿徒小号、&阿徒小号、#阿徒小号2以及[#8E3B36|重要线索]，正文阿徒小号不改。'
    const res = rewriteMatchPlayerMentions(input, players, renamed)

    expect(res.count).toBe(2)
    expect(res.text).toBe(
      '@#p1选择了@#p10。私聊提到#阿徒、&阿徒、#阿徒小号2以及[#8E3B36|重要线索]，正文阿徒小号不改。',
    )
  })

  it('plans renames across matches, skips sample matches, and counts exact events/mentions', () => {
    const m1 = makeMatch(
      'm1',
      [
        { id: 'p1', name: '阿徒小号' },
        { id: 'p2', name: '张三' },
      ],
      [
        '@#p1选择了@#p2。',
        '私聊中提到#阿徒小号与&阿徒小号，[#8E3B36|红字]。',
      ],
      { title: '第一局' },
    )
    const m2 = makeMatch(
      'm2',
      [
        { id: 'p1', name: '阿徒旧号' },
        { id: 'p2', name: '李四' },
      ],
      ['昨晚#阿徒旧号未发言。'],
      { title: '第二局' },
    )
    const sample = makeMatch(
      'sample',
      [{ id: 'p1', name: '阿徒小号' }],
      ['#阿徒小号'],
      { title: '示范局', isSample: true },
    )

    const plan = planBulkPlayerRename([m1, m2, sample], {
      阿徒旧号: '阿徒小号',
      阿徒小号: '阿徒',
    })

    expect(plan.sampleMatchesSkipped).toBe(1)
    expect(plan.skippedConflicts).toEqual([])
    expect(plan.affectedMatchCount).toBe(2)
    expect(plan.renamedSeatCount).toBe(2)
    expect(plan.rewrittenEventCount).toBe(2)
    expect(plan.rewrittenMentionCount).toBe(3)

    expect(plan.updatedMatches[0]?.players[0]?.name).toBe('阿徒')
    expect(plan.updatedMatches[0]?.events[0]?.text).toBe('@#p1选择了@#p2。')
    expect(plan.updatedMatches[0]?.events[1]?.text).toBe(
      '私聊中提到#阿徒与&阿徒，[#8E3B36|红字]。',
    )
    expect(plan.updatedMatches[1]?.players[0]?.name).toBe('阿徒')
    expect(plan.updatedMatches[1]?.events[0]?.text).toBe('昨晚#阿徒未发言。')
  })

  it('skips matches with same-match name collisions but allows unrelated untouched duplicates', () => {
    const conflictExisting = makeMatch(
      'c1',
      [
        { id: 'p1', name: '阿徒小号' },
        { id: 'p2', name: '阿徒' },
      ],
      ['#阿徒小号'],
      { title: '撞名局A' },
    )
    const conflictTwoAliases = makeMatch(
      'c2',
      [
        { id: 'p1', name: '阿徒小号' },
        { id: 'p2', name: '阿徒旧号' },
      ],
      [],
      { title: '撞名局B' },
    )
    const unrelatedDuplicate = makeMatch(
      'ok1',
      [
        { id: 'p1', name: '阿徒小号' },
        { id: 'p2', name: '路人' },
        { id: 'p3', name: '路人' },
      ],
      [],
      { title: '正常局' },
    )

    const plan = planBulkPlayerRename(
      [conflictExisting, conflictTwoAliases, unrelatedDuplicate],
      {
        阿徒小号: '阿徒',
        阿徒旧号: '阿徒',
      },
    )

    expect(plan.affectedMatchCount).toBe(1)
    expect(plan.updatedMatches[0]?.id).toBe('ok1')
    expect(plan.updatedMatches[0]?.players[0]?.name).toBe('阿徒')
    expect(plan.skippedConflicts).toHaveLength(2)
    expect(plan.skippedConflicts.map((c) => c.matchLabel)).toEqual([
      '撞名局A',
      '撞名局B',
    ])
  })

  it('handles case-insensitive matching and ignores matches already using the canonical casing', () => {
    const matchLower = makeMatch(
      'm-lower',
      [{ id: 'p1', name: '  alice_alt  ' }],
      ['#  alice_alt  '],
      { title: '大小写局' },
    )
    const matchAlreadyExact = makeMatch(
      'm-exact',
      [{ id: 'p1', name: 'Alice' }],
      ['#Alice'],
    )

    const plan = planBulkPlayerRename([matchLower, matchAlreadyExact], {
      ALICE_ALT: 'Alice',
    })

    expect(plan.affectedMatchCount).toBe(1)
    expect(plan.renamedSeatCount).toBe(1)
    expect(plan.updatedMatches[0]?.players[0]?.name).toBe('Alice')
    expect(plan.updatedMatches[0]?.events[0]?.text).toBe('#Alice')
  })
})
