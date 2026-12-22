import { describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import { computeMatchStats } from './matchStats'
import { extractMatchFacts } from '../../server/stats/extractMatchFacts'

describe('global stats extraction parity with local matchStats', () => {
  it('matches winner, true role attribution (cognitiveOverride), wins, and survival', () => {
    const match: Match = {
      schemaVersion: 1,
      id: 'parity-1',
      createdAt: '2026-12-10T10:00:00.000Z',
      updatedAt: '2026-12-10T12:00:00.000Z',
      title: 'Parity Fixture',
      script: {
        origin: { kind: 'official-library', editionId: 'tb' },
        id: 'tb',
        name: '暗流涌动',
        roles: [
          { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
          { id: 'librarian', name: '图书管理员', faction: 'townsfolk', source: 'official' },
          { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
          { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
          { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
          { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
        ],
      },
      settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: true },
      players: [
        { id: 'p1', seatIndex: 0, name: 'A', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: 'B', roleId: 'librarian' },
        { id: 'p3', seatIndex: 2, name: 'C', roleId: 'empath', cognitiveOverrideRoleId: 'drunk' },
        { id: 'p4', seatIndex: 3, name: 'D', roleId: 'poisoner' },
        { id: 'p5', seatIndex: 4, name: 'E', roleId: 'imp' },
      ],
      phases: [
        { id: 'n1', kind: 'night', index: 1 },
        { id: 'd1', kind: 'day', index: 1 },
      ],
      events: [
        { id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-10T10:05:00.000Z', payload: {}, text: '@#p1 现在是邪恶阵营。' },
        { id: 'e2', typeId: 'execute', phaseId: 'd1', at: '2026-12-10T10:20:00.000Z', payload: {}, targetPlayerIds: ['p5'], text: '白天处决了 @#p5。' },
        { id: 'e3', typeId: 'custom', phaseId: 'd1', at: '2026-12-10T10:25:00.000Z', payload: {}, text: '说书人宣布：善良阵营获胜！' },
      ],
      outcome: { winner: 'unset' },
      perspective: 'storyteller-omniscient',
    }
    const { script, ...body } = match
    const facts = extractMatchFacts(JSON.stringify(body), JSON.stringify(script), match.createdAt)!
    const local = computeMatchStats([match], { timeRange: 'all', minGames: 1 }, {}, 'zh-CN')

    expect(facts.effectiveWinner).toBe('good')
    expect(local.goodWins).toBe(1)
    expect(local.evilWins).toBe(0)

    for (const r of facts.roles) {
      const localRole = local.roles.find((lr) => lr.role.name === r.roleNameZh)
      expect(localRole).toBeDefined()
      expect(localRole?.games).toBe(1)
      expect(localRole?.wins).toBe(r.won)
      expect(localRole?.survivalCount).toBe(r.survived)
    }
  })
})
