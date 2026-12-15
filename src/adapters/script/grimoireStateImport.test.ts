import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from './officialRoleLibrary'
import { parseGrimoireStateJsonText } from './grimoireStateImport'

describe('parseGrimoireStateJsonText', () => {
  const tbScript = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')

  it('imports official edition, seats, cognitive override from reminders, bluffs, and skips mid-game flags', () => {
    const payload = JSON.stringify({
      edition: { id: 'tb' },
      bluffs: ['chef', 'slayer', 'recluse'],
      players: [
        {
          name: '阿徒',
          role: 'washerwoman',
          isDead: true,
          isVoteless: true,
          reminders: [{ role: 'washerwoman', name: '城镇居民' }],
        },
        {
          name: '酒鬼本鬼',
          role: 'empath',
          reminders: [{ role: 'drunk', name: '是酒鬼' }],
        },
        {
          name: '小果',
          role: { id: 'imp' },
        },
      ],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'zh-CN',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.scriptSnapshot.id).toBe('tb')
    expect(res.demonBluffRoleIds).toEqual(['chef', 'slayer', 'recluse'])
    expect(res.cognitiveOverrideCount).toBe(1)
    expect(res.ignoredMidGameFlagsCount).toBe(3) // isDead + isVoteless + 1 non-override reminder
    expect(res.seats).toEqual([
      {
        seatIndex: 0,
        player: { name: '阿徒', roleId: 'washerwoman' },
      },
      {
        seatIndex: 1,
        player: {
          name: '酒鬼本鬼',
          roleId: 'empath',
          cognitiveOverrideRoleId: 'drunk',
        },
      },
      {
        seatIndex: 2,
        player: { name: '小果', roleId: 'imp' },
      },
    ])
  })

  it('resolves embedded custom script roles array when edition is custom', () => {
    const payload = JSON.stringify({
      edition: { id: 'custom', name: '测试自定义剧本', author: 'Tester' },
      roles: [
        { id: '_meta', name: '测试自定义剧本', author: 'Tester' },
        { id: 'noble', name: '贵族', team: 'townsfolk' },
        { id: 'imp', name: '小恶魔', team: 'demon' },
      ],
      players: [
        { name: '甲', role: 'noble' },
        { name: '乙', role: 'imp' },
      ],
      bluffs: [],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'zh-CN',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.scriptChanged).toBe(true)
    expect(res.scriptSnapshot.name).toBe('测试自定义剧本')
    expect(res.seats.map((s) => s.player.roleId)).toEqual(['noble', 'imp'])
  })

  it('rejects script-only JSON arrays and invalid JSON cleanly', () => {
    const scriptArray = parseGrimoireStateJsonText('[{"id":"washerwoman"}]', {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'en',
    })
    expect(scriptArray.ok).toBe(false)
    if (!scriptArray.ok) {
      expect(scriptArray.errorCode).toBe('not_grimoire_script_array')
    }

    const badJson = parseGrimoireStateJsonText('{broken', {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'en',
    })
    expect(badJson.ok).toBe(false)
    if (!badJson.ok) {
      expect(badJson.errorCode).toBe('invalid_json')
    }
  })
})
