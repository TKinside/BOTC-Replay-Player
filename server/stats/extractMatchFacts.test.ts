import { describe, expect, it } from 'vitest'
import { extractMatchFacts } from './extractMatchFacts'

const TB_SCRIPT = JSON.stringify({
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
})

const CUSTOM_SCRIPT = JSON.stringify({
  origin: { kind: 'townsquare-json' },
  id: 'custom-script-1',
  name: '自制测试本',
  roles: [
    { id: 'my_hero', name: '村长', faction: 'townsfolk', source: 'script-json', ability: '每晚查验一人是否为村长。' },
    { id: 'my_mage', name: '学士', faction: 'townsfolk', source: 'script-json', ability: '首个夜晚得知一名邪恶玩家。' },
    { id: 'my_guard', name: '守卫', faction: 'townsfolk', source: 'script-json', ability: '保护一名玩家免死。' },
    { id: 'my_fool', name: '呆瓜', faction: 'outsider', source: 'script-json', ability: '不知道自己是谁。' },
    { id: 'my_spy', name: '暗探', faction: 'minion', source: 'script-json', ability: '每晚得知一个镇民。' },
    { id: 'my_boss', name: '首领', faction: 'demon', source: 'script-json', ability: '每晚杀死一名玩家。' },
  ],
})

function buildPlayers() {
  return [
    { id: 'p1', seatIndex: 0, name: 'A', roleId: 'washerwoman' },
    { id: 'p2', seatIndex: 1, name: 'B', roleId: 'librarian' },
    { id: 'p3', seatIndex: 2, name: 'C', roleId: 'empath', cognitiveOverrideRoleId: 'drunk' },
    { id: 'p4', seatIndex: 3, name: 'D', roleId: 'poisoner' },
    { id: 'p5', seatIndex: 4, name: 'E', roleId: 'imp' },
  ]
}

describe('extractMatchFacts', () => {
  it('extracts official script, true role via cognitiveOverride, survival, alignment flip, and derived outcome', () => {
    const matchJson = JSON.stringify({
      createdAt: '2026-12-01T10:00:00.000Z',
      players: buildPlayers(),
      phases: [
        { id: 'n1', kind: 'night', index: 1 },
        { id: 'd1', kind: 'day', index: 1 },
      ],
      events: [
        { id: 'e1', typeId: 'custom', phaseId: 'n1', text: '@#p1 变为邪恶阵营' },
        { id: 'e2', typeId: 'execute', phaseId: 'd1', targetPlayerIds: ['p5'], text: '白天处决了 @#p5' },
        { id: 'e3', typeId: 'custom', phaseId: 'd1', text: '说书人宣布：善良阵营获胜！' },
      ],
      outcome: { winner: 'unset' },
    })

    const facts = extractMatchFacts(matchJson, TB_SCRIPT, '2026-12-01T10:00:00.000Z')
    expect(facts).not.toBeNull()
    expect(facts?.isOfficialScript).toBe(true)
    expect(facts?.scriptKey).toBe('official:tb')
    expect(facts?.scriptNameEn).toBe('Trouble Brewing')
    expect(facts?.effectiveWinner).toBe('good')
    expect(facts?.isEligible).toBe(true)
    expect(facts?.playerBucket).toBe('5-6')

    const p1 = facts?.roles.find((r) => r.roleKey === 'official:washerwoman')
    expect(p1?.finalAlignment).toBe('evil')
    expect(p1?.won).toBe(0)
    expect(p1?.survived).toBe(1)

    // Cognitive override Drunk takes precedence as true role
    const p3 = facts?.roles.find((r) => r.roleKey === 'official:drunk')
    expect(p3).toBeDefined()
    expect(p3?.finalAlignment).toBe('good')
    expect(p3?.won).toBe(1)

    const p5 = facts?.roles.find((r) => r.roleKey === 'official:imp')
    expect(p5?.survived).toBe(0)
    expect(p5?.won).toBe(0)
  })

  it('respects manual outcome override and manual dead status override', () => {
    const matchJson = JSON.stringify({
      createdAt: '2026-12-02T10:00:00.000Z',
      players: buildPlayers(),
      phases: [{ id: 'd1', kind: 'day', index: 1 }],
      events: [{ id: 'e1', typeId: 'custom', phaseId: 'd1', text: '宣布善良获胜' }],
      outcome: { winner: 'evil' },
      meta: {
        outcomeSource: 'manual',
        playerStatusOverrides: {
          p2: { dead: { active: true } },
        },
      },
    })

    const facts = extractMatchFacts(matchJson, TB_SCRIPT, '2026-12-02T10:00:00.000Z')
    expect(facts?.effectiveWinner).toBe('evil')
    const p2 = facts?.roles.find((r) => r.roleKey === 'official:librarian')
    expect(p2?.survived).toBe(0)
    expect(p2?.won).toBe(0)
  })

  it('marks sample, ongoing, draw, <5 players, and <5 assigned roles as ineligible', () => {
    const sample = extractMatchFacts(
      JSON.stringify({
        createdAt: '2026-12-01T00:00:00.000Z',
        players: buildPlayers(),
        phases: [],
        events: [],
        outcome: { winner: 'good' },
        meta: { isSampleMatch: true },
      }),
      TB_SCRIPT,
      '2026-12-01T00:00:00.000Z',
    )
    expect(sample?.isEligible).toBe(false)

    const tooSmall = extractMatchFacts(
      JSON.stringify({
        createdAt: '2026-12-01T00:00:00.000Z',
        players: buildPlayers().slice(0, 4),
        phases: [],
        events: [],
        outcome: { winner: 'good' },
      }),
      TB_SCRIPT,
      '2026-12-01T00:00:00.000Z',
    )
    expect(tooSmall?.isEligible).toBe(false)
    expect(tooSmall?.playerBucket).toBe('lt5')

    const drawGame = extractMatchFacts(
      JSON.stringify({
        createdAt: '2026-12-01T00:00:00.000Z',
        players: buildPlayers(),
        phases: [],
        events: [],
        outcome: { winner: 'other', note: '平局' },
      }),
      TB_SCRIPT,
      '2026-12-01T00:00:00.000Z',
    )
    expect(drawGame?.effectiveWinner).toBe('draw')
    expect(drawGame?.isEligible).toBe(false)

    const missingRoles = extractMatchFacts(
      JSON.stringify({
        createdAt: '2026-12-01T00:00:00.000Z',
        players: buildPlayers().map((p, idx) => (idx === 0 ? { id: p.id, seatIndex: p.seatIndex, name: p.name } : p)),
        phases: [],
        events: [],
        outcome: { winner: 'evil' },
      }),
      TB_SCRIPT,
      '2026-12-01T00:00:00.000Z',
    )
    expect(missingRoles?.isEligible).toBe(false)
  })

  it('keeps custom scripts and custom roles separated from official keys', () => {
    const matchJson = JSON.stringify({
      createdAt: '2026-12-05T10:00:00.000Z',
      players: [
        { id: 'p1', seatIndex: 0, name: 'A', roleId: 'my_hero' },
        { id: 'p2', seatIndex: 1, name: 'B', roleId: 'my_mage' },
        { id: 'p3', seatIndex: 2, name: 'C', roleId: 'my_guard' },
        { id: 'p4', seatIndex: 3, name: 'D', roleId: 'my_fool' },
        { id: 'p5', seatIndex: 4, name: 'E', roleId: 'my_spy' },
        { id: 'p6', seatIndex: 5, name: 'F', roleId: 'my_boss' },
      ],
      phases: [],
      events: [],
      outcome: { winner: 'evil' },
    })

    const facts = extractMatchFacts(matchJson, CUSTOM_SCRIPT, '2026-12-05T10:00:00.000Z')
    expect(facts?.isOfficialScript).toBe(false)
    expect(facts?.scriptKey.startsWith('custom:')).toBe(true)
    expect(facts?.isEligible).toBe(true)
    expect(facts?.roles.every((r) => !r.isOfficialRole && r.roleKey.startsWith('custom:'))).toBe(true)
  })

  it('classifies legacy/revised official roles with divergent ability text as official', () => {
    const legacyScript = JSON.stringify({
      origin: { kind: 'townsquare-json' },
      id: 'legacy-official-mix',
      name: '旧版与改版混编',
      roles: [
        {
          id: 'acrobat_old1',
          name: '杂技演员（旧）',
          faction: 'outsider',
          source: 'script-json',
          ability: '每个夜晚*，如果你醉酒或中毒且邻近有镇民，你死亡。',
        },
        {
          id: 'custom_alsaahir',
          name: '戏法师',
          faction: 'townsfolk',
          source: 'script-json',
          ability: '每个白天你可以公开猜一次谁是坏人，全猜对则好人获胜。',
        },
        {
          id: 'nichen_old',
          name: '逆臣',
          faction: 'outsider',
          source: 'script-json',
          ability: '首个夜晚选一名玩家，谁先死于处决另一人当晚转邪恶。',
        },
        {
          id: 'gudiao_1',
          name: '蛊雕',
          faction: 'minion',
          source: 'script-json',
          ability: '每个夜晚，你要选择左或右：你得知该方向下一名存活镇民角色。',
        },
        {
          id: 'imp',
          name: '小恶魔',
          faction: 'demon',
          source: 'official',
        },
      ],
    })
    const matchJson = JSON.stringify({
      createdAt: '2026-12-06T10:00:00.000Z',
      players: [
        { id: 'p1', seatIndex: 0, name: 'A', roleId: 'acrobat_old1' },
        { id: 'p2', seatIndex: 1, name: 'B', roleId: 'custom_alsaahir' },
        { id: 'p3', seatIndex: 2, name: 'C', roleId: 'nichen_old' },
        { id: 'p4', seatIndex: 3, name: 'D', roleId: 'gudiao_1' },
        { id: 'p5', seatIndex: 4, name: 'E', roleId: 'imp' },
      ],
      phases: [],
      events: [],
      outcome: { winner: 'good' },
    })

    const facts = extractMatchFacts(matchJson, legacyScript, '2026-12-06T10:00:00.000Z')
    expect(facts?.isEligible).toBe(true)
    expect(facts?.roles.every((r) => r.isOfficialRole && r.roleKey.startsWith('official:'))).toBe(true)
    const acrobat = facts?.roles.find((r) => r.roleKey === 'official:acrobat')
    expect(acrobat?.roleFaction).toBe('townsfolk')
    expect(acrobat?.finalAlignment).toBe('good')
    expect(acrobat?.won).toBe(1)
  })
})
