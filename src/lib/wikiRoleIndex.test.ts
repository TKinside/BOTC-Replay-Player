import { describe, expect, it } from 'vitest'
import { findScriptJinxes, findScriptJinxesWithInPlay } from './wikiRoleIndex'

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
