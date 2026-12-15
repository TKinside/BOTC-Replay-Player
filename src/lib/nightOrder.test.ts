import { describe, expect, it } from 'vitest'
import type { Player, RoleDef } from '@/domain'
import {
  computeTableNightOrderRanks,
  getOrderedNightActors,
  isPureOncePerGameNightRole,
  parseNightOrderNumber,
  resolveRoleNightOrder,
} from './nightOrder'

describe('parseNightOrderNumber', () => {
  it('accepts positive finite numbers and numeric strings, rejects 0/negative/blank', () => {
    expect(parseNightOrderNumber(17)).toBe(17)
    expect(parseNightOrderNumber('32.5')).toBe(32.5)
    expect(parseNightOrderNumber(0)).toBeUndefined()
    expect(parseNightOrderNumber('0')).toBeUndefined()
    expect(parseNightOrderNumber(-3)).toBeUndefined()
    expect(parseNightOrderNumber('')).toBeUndefined()
    expect(parseNightOrderNumber('abc')).toBeUndefined()
    expect(parseNightOrderNumber(null)).toBeUndefined()
  })
})

describe('resolveRoleNightOrder', () => {
  it('reads direct RoleDef values, raw JSON fallback, _meta index, and official fallback', () => {
    expect(
      resolveRoleNightOrder({
        id: 'custom_a',
        firstNight: 12,
        otherNight: 25,
      }),
    ).toEqual({ firstNight: 12, otherNight: 25 })

    // Previously saved match where night order only exists on `raw`
    expect(
      resolveRoleNightOrder({
        id: 'custom_saved',
        raw: { id: 'custom_saved', firstNight: 8, otherNight: '19' },
      }),
    ).toEqual({ firstNight: 8, otherNight: 19 })

    // _meta order arrays (keys are normalized with cleanRoleId)
    const metaFirst = new Map([['custommeta', 3]])
    const metaOther = new Map([['custommeta', 5]])
    expect(
      resolveRoleNightOrder(
        { id: 'custom_meta' },
        metaFirst,
        metaOther,
      ),
    ).toEqual({ firstNight: 3, otherNight: 5 })

    // Official Trouble Brewing fallback when raw does not explicitly override with 0
    expect(resolveRoleNightOrder({ id: 'poisoner' })).toEqual({
      firstNight: 17,
      otherNight: 8,
    })

    // Explicit raw 0 suppresses official fallback
    expect(
      resolveRoleNightOrder({
        id: 'poisoner',
        raw: { id: 'poisoner', firstNight: 0, otherNight: 0 },
      }),
    ).toEqual({ firstNight: undefined, otherNight: undefined })
  })
})

describe('computeTableNightOrderRanks', () => {
  const roles: RoleDef[] = [
    {
      id: 'poisoner',
      name: '投毒者',
      faction: 'minion',
      firstNight: 17,
      otherNight: 8,
      source: 'official',
    },
    {
      id: 'washerwoman',
      name: '洗衣妇',
      faction: 'townsfolk',
      firstNight: 32,
      source: 'official',
    },
    {
      id: 'librarian',
      name: '图书管理员',
      faction: 'townsfolk',
      firstNight: 33,
      source: 'official',
    },
    {
      id: 'fortuneteller',
      name: '占卜师',
      faction: 'townsfolk',
      firstNight: 37,
      otherNight: 54,
      source: 'official',
    },
    {
      id: 'imp',
      name: '小恶魔',
      faction: 'demon',
      otherNight: 24,
      source: 'official',
    },
    {
      id: 'drunk',
      name: '酒鬼',
      faction: 'outsider',
      ability: '你不知道你是酒鬼。你以为你是一个镇民角色，但其实你不是。',
      source: 'official',
    },
    {
      id: 'lunatic',
      name: '疯子',
      faction: 'outsider',
      ability: '你以为你是一个恶魔，但其实你不是。',
      firstNight: 7,
      otherNight: 21,
      source: 'script-json',
    },
    {
      id: 'soldier',
      name: '士兵',
      faction: 'townsfolk',
      source: 'official',
    },
  ]

  it('computes 1-based dense rankings where smaller numbers act earlier', () => {
    const players: Player[] = [
      { id: 'p1', seatIndex: 0, name: '甲', roleId: 'fortuneteller' },
      { id: 'p2', seatIndex: 1, name: '乙', roleId: 'poisoner' },
      { id: 'p3', seatIndex: 2, name: '丙', roleId: 'washerwoman' },
      { id: 'p4', seatIndex: 3, name: '丁', roleId: 'imp' },
      { id: 'p5', seatIndex: 4, name: '戊', roleId: 'soldier' },
    ]

    const result = computeTableNightOrderRanks(players, roles)
    expect(result.hasAnyFirstNight).toBe(true)
    expect(result.hasAnyOtherNight).toBe(true)

    // First night raw: poisoner(17) < washerwoman(32) < fortuneteller(37)
    expect(result.byPlayerId.get('p2')?.firstNightRank).toBe(1)
    expect(result.byPlayerId.get('p3')?.firstNightRank).toBe(2)
    expect(result.byPlayerId.get('p1')?.firstNightRank).toBe(3)
    expect(result.byPlayerId.get('p4')?.firstNightRank).toBeUndefined()
    expect(result.byPlayerId.get('p5')?.firstNightRank).toBeUndefined()

    // Other night raw: poisoner(8) < imp(24) < fortuneteller(54)
    expect(result.byPlayerId.get('p2')?.otherNightRank).toBe(1)
    expect(result.byPlayerId.get('p4')?.otherNightRank).toBe(2)
    expect(result.byPlayerId.get('p1')?.otherNightRank).toBe(3)
    expect(result.byPlayerId.get('p3')?.otherNightRank).toBeUndefined()
    expect(result.byPlayerId.get('p5')?.otherNightRank).toBeUndefined()
  })

  it('gives identical raw night values the same dense rank', () => {
    const tieRoles: RoleDef[] = [
      { id: 'a', name: 'A', faction: 'townsfolk', firstNight: 10, source: 'user' },
      { id: 'b', name: 'B', faction: 'townsfolk', firstNight: 10, source: 'user' },
      { id: 'c', name: 'C', faction: 'townsfolk', firstNight: 20, source: 'user' },
    ]
    const players: Player[] = [
      { id: 'p1', seatIndex: 0, name: '甲', roleId: 'a' },
      { id: 'p2', seatIndex: 1, name: '乙', roleId: 'b' },
      { id: 'p3', seatIndex: 2, name: '丙', roleId: 'c' },
    ]
    const result = computeTableNightOrderRanks(players, tieRoles)
    expect(result.byPlayerId.get('p1')?.firstNightRank).toBe(1)
    expect(result.byPlayerId.get('p2')?.firstNightRank).toBe(1)
    expect(result.byPlayerId.get('p3')?.firstNightRank).toBe(2)
  })

  it('always uses perceived role night order for cognitive-override seats', () => {
    const players: Player[] = [
      // 酒鬼以为自己是图书管理员 -> 读取所认知的图书管理员首夜 33
      {
        id: 'p1',
        seatIndex: 0,
        name: '甲',
        roleId: 'librarian',
        cognitiveOverrideRoleId: 'drunk',
      },
      // 疯子以为自己是小恶魔 -> 仅读取小恶魔(首夜无、次夜 24)，不泄漏疯子自身首夜 7
      {
        id: 'p2',
        seatIndex: 1,
        name: '乙',
        roleId: 'imp',
        cognitiveOverrideRoleId: 'lunatic',
      },
      // 洗衣妇首夜 32
      {
        id: 'p3',
        seatIndex: 2,
        name: '丙',
        roleId: 'washerwoman',
      },
      // 疯子以为自己是士兵 -> 士兵无夜序，不泄漏疯子自身首夜 7 / 次夜 21
      {
        id: 'p4',
        seatIndex: 3,
        name: '丁',
        roleId: 'soldier',
        cognitiveOverrideRoleId: 'lunatic',
      },
    ]

    const result = computeTableNightOrderRanks(players, roles)
    // First night: washerwoman(32) < librarian(33); lunatic-as-imp & lunatic-as-soldier have none
    expect(result.byPlayerId.get('p3')?.firstNightRank).toBe(1)
    expect(result.byPlayerId.get('p1')?.firstNightRank).toBe(2)
    expect(result.byPlayerId.get('p2')?.firstNightRank).toBeUndefined()
    expect(result.byPlayerId.get('p4')?.firstNightRank).toBeUndefined()
    // Other night: only imp(24) from p2's perceived role
    expect(result.byPlayerId.get('p2')?.otherNightRank).toBe(1)
    expect(result.byPlayerId.get('p1')?.otherNightRank).toBeUndefined()
    expect(result.byPlayerId.get('p4')?.otherNightRank).toBeUndefined()
  })

  it('supports _meta.firstNight and _meta.otherNight arrays', () => {
    const metaRoles: RoleDef[] = [
      { id: 'alpha', name: '甲角', faction: 'townsfolk', source: 'script-json' },
      { id: 'beta', name: '乙角', faction: 'minion', source: 'script-json' },
    ]
    const players: Player[] = [
      { id: 'p1', seatIndex: 0, name: '一', roleId: 'alpha' },
      { id: 'p2', seatIndex: 1, name: '二', roleId: 'beta' },
    ]
    const result = computeTableNightOrderRanks(players, metaRoles, {
      firstNight: ['beta', 'alpha'],
      otherNight: ['alpha'],
    })
    expect(result.byPlayerId.get('p2')?.firstNightRank).toBe(1)
    expect(result.byPlayerId.get('p1')?.firstNightRank).toBe(2)
    expect(result.byPlayerId.get('p1')?.otherNightRank).toBe(1)
    expect(result.byPlayerId.get('p2')?.otherNightRank).toBeUndefined()

    const firstActors = getOrderedNightActors(players, result, 'first')
    expect(firstActors.map((a) => ({ id: a.player.id, rank: a.rank }))).toEqual(
      [
        { id: 'p2', rank: 1 },
        { id: 'p1', rank: 2 },
      ],
    )
    const otherActors = getOrderedNightActors(players, result, 'other')
    expect(otherActors.map((a) => ({ id: a.player.id, rank: a.rank }))).toEqual(
      [{ id: 'p1', rank: 1 }],
    )
  })

  it('inserts gained role abilities into unified dense night order while preserving cognitive-override isolation', () => {
    const extendedRoles: RoleDef[] = [
      ...roles,
      {
        id: 'philosopher',
        name: '哲学家',
        faction: 'townsfolk',
        firstNight: 2,
        otherNight: 2,
        ability:
          '每局游戏限一次，在夜晚时，你可以选择一个善良角色：你获得该角色的能力。 如果这个角色在场，他醉酒。',
        source: 'official',
      },
      {
        id: 'snakecharmer',
        name: '舞蛇人',
        faction: 'townsfolk',
        firstNight: 20,
        otherNight: 12,
        ability:
          '每个夜晚，你要选择一名存活的玩家：如果你选中了恶魔，你和他交换角色和阵营，然后他中毒。',
        source: 'official',
      },
    ]

    const players = [
      {
        id: 'p1',
        seatIndex: 0,
        name: 'A',
        roleId: 'philosopher',
        gainedAbilities: [
          { kind: 'role' as const, roleId: 'snakecharmer', roleName: '舞蛇人' },
        ],
      },
      {
        id: 'p2',
        seatIndex: 1,
        name: 'B',
        roleId: 'imp',
        gainedAbilities: [
          { kind: 'role' as const, roleId: 'fortuneteller', roleName: '占卜师' },
        ],
      },
      {
        id: 'p3',
        seatIndex: 2,
        name: 'C',
        roleId: 'imp',
        cognitiveOverrideRoleId: 'lunatic',
        gainedAbilities: [
          { kind: 'role' as const, roleId: 'fortuneteller', roleName: '占卜师' },
        ],
      },
    ]

    const res = computeTableNightOrderRanks(players, extendedRoles)
    // First night: philosopher(2) -> snakecharmer(20) -> fortuneteller(37); lunatic main never leaks
    expect(res.byPlayerId.get('p1')?.firstNightSlots.map((s) => `${s.source}:${s.roleId}:${s.rank}`)).toEqual([
      'main:philosopher:1',
      'gained:snakecharmer:2',
    ])
    expect(res.byPlayerId.get('p2')?.firstNightSlots.map((s) => `${s.source}:${s.roleId}:${s.rank}`)).toEqual([
      'gained:fortuneteller:3',
    ])
    expect(res.byPlayerId.get('p3')?.firstNightSlots.map((s) => `${s.source}:${s.roleId}:${s.rank}`)).toEqual([
      'gained:fortuneteller:3',
    ])

    // Other night: philosopher(2) -> snakecharmer(12) -> imp(24) -> fortuneteller(54)
    expect(res.byPlayerId.get('p2')?.otherNightSlots.map((s) => `${s.source}:${s.roleId}:${s.rank}`)).toEqual([
      'main:imp:3',
      'gained:fortuneteller:4',
    ])

    const orderedOther = getOrderedNightActors(players, res, 'other')
    expect(
      orderedOther.map((a) => `${a.player.id}:${a.source}:${a.roleId}:${a.rank}`),
    ).toEqual([
      'p1:main:philosopher:1',
      'p1:gained:snakecharmer:2',
      'p2:main:imp:3',
      'p3:main:imp:3',
      'p2:gained:fortuneteller:4',
      'p3:gained:fortuneteller:4',
    ])
  })
})

describe('isPureOncePerGameNightRole', () => {
  it('detects pure once-per-game night abilities while excluding recurring night roles and daytime once roles', () => {
    const pureOnceIds = [
      'philosopher',
      'courtier',
      'assassin',
      'professor',
      'engineer',
      'seamstress',
      'huntsman',
      'nightwatchman',
      'bonecollector',
      'zhen',
    ]
    for (const id of pureOnceIds) {
      expect(isPureOncePerGameNightRole({ id, name: id })).toBe(true)
    }

    const excludedIds = [
      'fanggu',
      'gudiao',
      'guhuoniao',
      'zombuul',
      'shijie',
      'washerwoman',
      'imp',
      'fortuneteller',
      'slayer',
      'artist',
    ]
    for (const id of excludedIds) {
      expect(isPureOncePerGameNightRole({ id, name: id })).toBe(false)
    }

    // Custom 【限】 / [限] and specific single-night phrasings
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_xian_night',
        name: '自定义限次',
        ability: '【限】在夜晚选择一名玩家并使其得知一个数字。',
      }),
    ).toBe(true)
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_xian_other_order',
        name: '限次带次夜',
        ability: '[限]选择一名玩家并交换其邻座能力。',
        otherNight: 18,
      }),
    ).toBe(true)
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_specific_night',
        name: '特定夜',
        ability: '在第三个夜晚，你要唤醒并得知所有外来者。',
        otherNight: 25,
      }),
    ).toBe(true)
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_first_night_with_other',
        name: '首夜兼次夜',
        ability: '在你的首个夜晚，选择一名玩家：你得知他的角色。',
        firstNight: 12,
        otherNight: 30,
      }),
    ).toBe(true)

    // Guard against daytime 【限】 without otherNight and alternating/recurring nights
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_xian_day',
        name: '白天限次',
        ability: '【限】在白天公开宣称一名玩家并令其死亡。',
      }),
    ).toBe(false)
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_odd_night',
        name: '奇数夜',
        ability: '在奇数夜晚，选择一名玩家并查看其阵营。',
        otherNight: 20,
      }),
    ).toBe(false)
    expect(
      isPureOncePerGameNightRole({
        id: 'diy_recurring_xian',
        name: '每晚限次复合',
        ability: '每个夜晚都要选择一名玩家。每局限一次，使其醉酒。',
        otherNight: 22,
      }),
    ).toBe(false)
  })
})
