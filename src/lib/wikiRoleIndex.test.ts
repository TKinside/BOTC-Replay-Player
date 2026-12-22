import { describe, expect, it } from 'vitest'
import {
  findScriptJinxes,
  findScriptJinxesWithInPlay,
  inferMechanicsFromAbilityText,
} from './wikiRoleIndex'

describe('findScriptJinxes', () => {
  it('returns empty array when fewer than 2 roles or no jinx pairs exist', () => {
    expect(findScriptJinxes([], 'zh-CN')).toEqual([])
    expect(findScriptJinxes([{ id: 'washerwoman', name: '洗衣妇' }], 'zh-CN')).toEqual([])
    expect(
      findScriptJinxes(
        [
          { id: 'washerwoman', name: '洗衣妇' },
          { id: 'imp', name: '小恶魔' },
        ],
        'zh-CN',
      ),
    ).toEqual([])
  })

  it('finds matching jinxes across a script in both zh-CN and en', () => {
    const roles = [
      { id: 'alchemist', name: '炼金术士' },
      { id: 'spy', name: '间谍' },
      { id: 'alhadikhia', name: '哈迪寂亚' },
      { id: 'mastermind', name: '主谋' },
    ]
    const zh = findScriptJinxes(roles, 'zh-CN')
    expect(zh.length).toBeGreaterThanOrEqual(2)
    expect(zh.some((j) => j.roleAId === 'alchemist' && j.roleBId === 'spy')).toBe(true)
    expect(zh.some((j) => j.roleAId === 'alhadikhia' && j.roleBId === 'mastermind')).toBe(true)

    const en = findScriptJinxes(roles, 'en')
    const alcSpyEn = en.find((j) => j.roleAId === 'alchemist' && j.roleBId === 'spy')
    expect(alcSpyEn).toBeDefined()
    expect(alcSpyEn?.roleAName).toBe('Alchemist')
    expect(alcSpyEn?.roleBName).toBe('Spy')
  })

  it('marks in-play jinx pairs and sorts them ahead of out-of-play jinxes', () => {
    const scriptRoles = [
      { id: 'alchemist', name: '炼金术士' },
      { id: 'spy', name: '间谍' },
      { id: 'alhadikhia', name: '哈迪寂亚' },
      { id: 'mastermind', name: '主谋' },
    ]
    const inPlayRoles = [
      { id: 'alhadikhia', name: '哈迪寂亚' },
      { id: 'mastermind', name: '主谋' },
      { id: 'alchemist', name: '炼金术士' },
    ]

    const list = findScriptJinxesWithInPlay(scriptRoles, inPlayRoles, 'zh-CN')
    expect(list.length).toBeGreaterThanOrEqual(2)
    expect(list[0]?.bothInPlay).toBe(true)
    expect(list[0]?.jinx.roleAId).toBe('alhadikhia')
    const alcSpy = list.find(
      (item) => item.jinx.roleAId === 'alchemist' && item.jinx.roleBId === 'spy',
    )
    expect(alcSpy?.bothInPlay).toBe(false)
  })
})

describe('inferMechanicsFromAbilityText', () => {
  it('distinguishes per-day/night limits from once-per-game and composite loop+once roles', () => {
    expect(
      inferMechanicsFromAbilityText('每个白天限一次，你可以公开选择一名玩家。').oncePerGame,
    ).toBe(false)
    expect(
      inferMechanicsFromAbilityText('每个夜晚限一次，你可以转移一次目标。').oncePerGame,
    ).toBe(false)
    expect(
      inferMechanicsFromAbilityText('Once per day, publicly choose a player.').oncePerGame,
    ).toBe(false)
    expect(
      inferMechanicsFromAbilityText('每局游戏限一次，在白天时你可以猜一名玩家。').oncePerGame,
    ).toBe(true)
    expect(
      inferMechanicsFromAbilityText(
        '每个夜晚，你要选择一名玩家使其醉酒。每局游戏限一次，你可以改变方向。',
      ).oncePerGame,
    ).toBe(false)
  })

  it('scopes on-death/on-execution strictly to this character and separates active self-death cost', () => {
    const otherExecuted = inferMechanicsFromAbilityText(
      '每个夜晚*，你要选择一名玩家：他死亡。每局游戏限一次，当爪牙死于处决时，你可能获得他的能力。',
    )
    expect(otherExecuted.timing).not.toContain('on-death')
    expect(otherExecuted.timing).not.toContain('on-execution')
    expect(otherExecuted.worksWhileDead).toBe(false)

    const selfCost = inferMechanicsFromAbilityText(
      '每个夜晚*，你要选择一名玩家：如果你选中了恶魔，你死亡。',
    )
    expect(selfCost.timing).not.toContain('on-death')
    expect(selfCost.worksWhileDead).toBe(false)

    const selfExec = inferMechanicsFromAbilityText(
      '如果你死于处决，你的阵营落败。',
    )
    expect(selfExec.timing).toContain('on-death')
    expect(selfExec.timing).toContain('on-execution')
    expect(selfExec.worksWhileDead).toBe(true)

    const persistDead = inferMechanicsFromAbilityText(
      '在你的首个夜晚，你会得知两名玩家。他们之中会有一人醉酒，即使你已死亡。',
    )
    expect(persistDead.worksWhileDead).toBe(true)
  })

  it('detects setup timing for cognitive overrides and entry-time aura drunk/poison', () => {
    expect(
      inferMechanicsFromAbilityText('你以为你是一个外来者，但你实际上不是。').timing,
    ).toContain('setup')
    expect(
      inferMechanicsFromAbilityText('You think you are a Townsfolk, but you are not.').timing,
    ).toContain('setup')
    expect(
      inferMechanicsFromAbilityText('与你邻近的善良玩家之一醉酒，即使你死于处决。').timing,
    ).toContain('setup')
  })
})
