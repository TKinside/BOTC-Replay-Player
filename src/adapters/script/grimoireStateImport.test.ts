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

  it('imports limpy01/townsquare compressed custom+official mixed Grimoire JSON cleanly', () => {
    const payload = JSON.stringify({
      bluffs: ['astronomer', 'noble', 'surveyor'],
      edition: {
        id: 'custom',
        name: '无岸异象',
        author: '甘竹豆豉鲮鱼',
      },
      roles: [
        { id: 'mathematician' },
        { id: 'noble' },
        { id: 'drunk' },
        {
          '0': 'astronomer',
          '1': '天文学家',
          '2': 'https://img.remit.ee/i/TEHHU8EEKTHR',
          '3': '每个夜晚，你要选择一名玩家并猜测其身份。',
        },
        {
          '0': 'surveyor',
          '1': '测绘员',
          '2': 'https://img.remit.ee/i/RljaFaB50utv',
          '3': '每个夜晚*，得知相邻玩家的阵营情况。',
          '5': 12500,
          '7': 16000,
        },
        {
          '0': 'debtor',
          '1': '负债人',
          '2': 'https://img.remit.ee/i/fsQvkkmtLs6o',
          '3': '在你的首个夜晚，你选择一名除此以外的玩家：当他投票时你必须投票。',
          '13': 'outsider',
        },
        {
          '0': 'executioner',
          '1': '执行手',
          '2': 'https://img.remit.ee/i/UqaeloHEelzp',
          '3': '在每个夜晚，你要选择两名玩家：如果明天白天他们之一被处决……',
          '13': 'minion',
        },
        {
          '0': 'crimson_tea',
          '1': '猩红茶会',
          '2': 'https://img.remit.ee/i/Kr6YCxHoLy',
          '3': '每个夜晚*，你要选择一名玩家：他死亡。',
          '13': 'demon',
        },
      ],
      fabled: [
        { id: 'storyteller' },
        {
          '0': 'custom_fabled',
          '1': '说书人准则',
          '3': '不允许说书人头像好看。',
          '13': 'fabled',
        },
      ],
      players: [
        { name: '一号', role: 'astronomer', isSecretVoteless: true },
        {
          name: '二号',
          role: 'mathematician',
          stReminders: [{ role: 'drunk', name: '是酒鬼' }],
        },
        { name: '三号', role: 'noble' },
        { name: '四号', role: 'debtor' },
        { name: '五号', role: 'executioner' },
        { name: '六号', role: 'crimson_tea' },
        { name: '空位', role: {} },
      ],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'zh-CN',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.warnings).toEqual([])
    expect(res.scriptChanged).toBe(true)
    expect(res.scriptSnapshot.name).toBe('无岸异象')
    expect(res.scriptSnapshot.author).toBe('甘竹豆豉鲮鱼')
    expect(res.demonBluffRoleIds).toEqual(['astronomer', 'noble', 'surveyor'])
    expect(res.cognitiveOverrideCount).toBe(1)
    expect(res.ignoredMidGameFlagsCount).toBe(1) // isSecretVoteless

    const byId = new Map(res.scriptSnapshot.roles.map((r) => [r.id, r]))
    expect(byId.get('mathematician')?.name).toBe('数学家')
    expect(byId.get('noble')).toMatchObject({ name: '贵族', faction: 'townsfolk' })
    expect(byId.get('astronomer')).toMatchObject({
      name: '天文学家',
      faction: 'townsfolk',
      imageUrl: 'https://img.remit.ee/i/TEHHU8EEKTHR',
    })
    expect(byId.get('surveyor')).toMatchObject({
      firstNight: 12500,
      otherNight: 16000,
    })
    expect(byId.get('debtor')?.faction).toBe('outsider')
    expect(byId.get('executioner')?.faction).toBe('minion')
    expect(byId.get('crimsontea')?.faction).toBe('demon')
    expect(byId.get('customfabled')?.faction).toBe('fabled')
    expect(byId.has('storyteller')).toBe(false)

    expect(res.seats.map((s) => s.player)).toEqual([
      { name: '一号', roleId: 'astronomer' },
      { name: '二号', roleId: 'mathematician', cognitiveOverrideRoleId: 'drunk' },
      { name: '三号', roleId: 'noble' },
      { name: '四号', roleId: 'debtor' },
      { name: '五号', roleId: 'executioner' },
      { name: '六号', roleId: 'crimsontea' },
      { name: '空位' },
    ])
  })

  it('imports bra1n/townsquare compressed custom roles using keys 11 and 12', () => {
    const payload = JSON.stringify({
      edition: { id: 'custom', name: 'Bra1n 测试本' },
      roles: [
        { id: 'washerwoman' },
        {
          '0': 'custom_outsider',
          '1': '自制外来者',
          '3': '能力描述',
          '11': true,
          '12': 'outsider',
        },
      ],
      players: [
        { name: 'A', role: 'washerwoman' },
        { name: 'B', role: 'custom_outsider' },
      ],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'zh-CN',
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.warnings).toEqual([])
    const outsider = res.scriptSnapshot.roles.find((r) => r.id === 'customoutsider')
    expect(outsider).toMatchObject({
      name: '自制外来者',
      faction: 'outsider',
    })
    expect(outsider?.raw?.setup).toBe(true)
    expect(res.seats.map((s) => s.player.roleId)).toEqual([
      'washerwoman',
      'customoutsider',
    ])
  })

  it('picks the best matching saved version by embedded role overlap and attaches savedScriptId', () => {
    const savedV1 = {
      id: 'saved-v1',
      name: '双版本本',
      version: 'v1',
      pinned: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' as const },
        id: 'saved-v1',
        name: '双版本本',
        version: 'v1',
        roles: [
          { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'imp', name: '小恶魔', faction: 'demon' as const, source: 'official' as const },
        ],
      },
    }
    const savedV2 = {
      id: 'saved-v2',
      name: '双版本本',
      version: 'v2',
      pinned: false,
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' as const },
        id: 'saved-v2',
        name: '双版本本',
        version: 'v2',
        roles: [
          { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'noble', name: '贵族', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'fanggu', name: '方古', faction: 'demon' as const, source: 'official' as const },
        ],
      },
    }

    const payload = JSON.stringify({
      edition: { id: 'custom', name: '双版本本' },
      roles: [{ id: 'washerwoman' }, { id: 'noble' }, { id: 'fanggu' }],
      players: [
        { name: '甲', role: 'noble' },
        { name: '乙', role: 'fanggu' },
      ],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [savedV1, savedV2],
      locale: 'zh-CN',
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.scriptSnapshot.version).toBe('v2')
    expect(res.scriptSnapshot.meta?.savedScriptId).toBe('saved-v2')
  })
})
