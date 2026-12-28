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
        isSeated: false,
      },
      {
        seatIndex: 1,
        player: {
          name: '酒鬼本鬼',
          roleId: 'empath',
          cognitiveOverrideRoleId: 'drunk',
        },
        isSeated: false,
      },
      {
        seatIndex: 2,
        player: { name: '小果', roleId: 'imp' },
        isSeated: false,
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

  it('maps botcgrimoire.top edition id "all" with empty roles to built-in all-roles (205 roles)', () => {
    const payload = JSON.stringify({
      edition: { id: 'all' },
      roles: '',
      bluffs: ['noble'],
      players: [
        { name: '甲', role: 'noble' },
        { name: '乙', role: 'mathematician' },
        { name: '丙', role: 'fanggu' },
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
    expect(res.scriptSnapshot.id).toBe('all-roles')
    expect(res.scriptSnapshot.roles.length).toBeGreaterThanOrEqual(200)
    expect(res.scriptChanged).toBe(true)
    expect(res.demonBluffRoleIds).toEqual(['noble'])
    expect(res.seats.map((s) => s.player.roleId)).toEqual([
      'noble',
      'mathematician',
      'fanggu',
    ])
  })

  it('strips "by 作者" suffix and links saved custom script via loose name and cross-name high overlap', () => {
    const savedWx = {
      id: 'saved-wx',
      name: '无序宪章',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' as const },
        id: 'saved-wx',
        name: '无序宪章',
        roles: [
          { id: 'arcanist', name: '秘仪师', faction: 'townsfolk' as const, ability: '旧能力描述', source: 'script-json' as const },
          { id: 'fugitive', name: '逃犯', faction: 'townsfolk' as const, source: 'script-json' as const },
          { id: 'tarotist', name: '塔罗师', faction: 'townsfolk' as const, source: 'script-json' as const },
          { id: 'acrobat', name: '杂技演员', faction: 'outsider' as const, source: 'official' as const },
          { id: 'noble', name: '贵族', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'fanggu', name: '方古', faction: 'demon' as const, source: 'official' as const },
        ],
      },
    }

    const byAuthorPayload = JSON.stringify({
      edition: { id: 'custom', name: '无序宪章 by 甘竹豆豉鲮鱼' },
      roles: [
        { '0': 'arcanist', '1': '秘仪师', '3': '精简后能力描述' },
        { '0': 'fugitive', '1': '逃犯', '3': '逃犯能力' },
        { '0': 'tarotist', '1': '塔罗师', '3': '塔罗师能力' },
        { id: 'acrobat' },
        { id: 'noble' },
        { id: 'fanggu' },
      ],
      players: [
        { name: '甲', role: 'arcanist' },
        { name: '乙', role: 'fanggu' },
      ],
    })

    const resByAuthor = parseGrimoireStateJsonText(byAuthorPayload, {
      currentScript: tbScript,
      savedScripts: [savedWx],
      locale: 'zh-CN',
    })
    expect(resByAuthor.ok).toBe(true)
    if (!resByAuthor.ok) return
    expect(resByAuthor.scriptSnapshot.name).toBe('无序宪章')
    expect(resByAuthor.scriptSnapshot.author).toBe('甘竹豆豉鲮鱼')
    expect(resByAuthor.scriptSnapshot.meta?.savedScriptId).toBe('saved-wx')

    const crossNamePayload = JSON.stringify({
      edition: { id: 'custom', name: '临时房间剧本名' },
      roles: [
        { '0': 'arcanist', '1': '秘仪师', '3': '精简后能力描述' },
        { '0': 'fugitive', '1': '逃犯', '3': '逃犯能力' },
        { '0': 'tarotist', '1': '塔罗师', '3': '塔罗师能力' },
        { id: 'acrobat' },
        { id: 'noble' },
        { id: 'fanggu' },
        { id: 'chef' },
      ],
      players: [{ name: '甲', role: 'arcanist' }],
    })
    const resCross = parseGrimoireStateJsonText(crossNamePayload, {
      currentScript: tbScript,
      savedScripts: [savedWx],
      locale: 'zh-CN',
    })
    expect(resCross.ok).toBe(true)
    if (!resCross.ok) return
    expect(resCross.scriptSnapshot.meta?.savedScriptId).toBe('saved-wx')
  })

  it('captures grimoirePlayerId and derives isSeated from non-empty player.id', () => {
    const payload = JSON.stringify({
      edition: { id: 'tb' },
      players: [
        { id: 'gr-101', name: 'Alice', role: 'chef' },
        { id: '', name: '空座', role: 'empath' },
        { name: 'NoId', role: 'imp' },
      ],
    })
    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'zh-CN',
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.seats[0]).toMatchObject({
      seatIndex: 0,
      grimoirePlayerId: 'gr-101',
      isSeated: true,
    })
    expect(res.seats[1]?.grimoirePlayerId).toBeUndefined()
    expect(res.seats[1]?.isSeated).toBe(false)
    expect(res.seats[2]?.grimoirePlayerId).toBeUndefined()
    expect(res.seats[2]?.isSeated).toBe(false)
  })

  it('auto-assembles a ScriptSnapshot from seats/bluffs/fabled when custom edition has empty roles and is absent from library', () => {
    const payload = JSON.stringify({
      edition: { id: 'custom', name: '黑水异闻 by 匿名作者' },
      roles: [],
      bluffs: ['noble', '方古'],
      fabled: [
        { id: 'storyteller' },
        { id: 'djinn' },
        {
          '0': 'house_rule',
          '1': '房规传奇',
          '3': '测试传奇规则。',
          '13': 'fabled',
        },
      ],
      players: [
        { name: '甲', role: 'clockmaker' },
        {
          name: '乙',
          role: 'empath',
          reminders: [{ role: 'drunk', name: '是酒鬼' }],
        },
        {
          name: '丙',
          role: {
            id: 'star_gazer',
            name: '观星者',
            team: 'townsfolk',
            ability: '每个夜晚，得知一名玩家的阵营。',
            firstNight: 18,
          },
        },
        {
          name: '丁',
          role: {
            '0': 'abyss_lord',
            '1': '深渊领主',
            '2': 'https://img.example.com/abyss.png',
            '3': '每个夜晚*，选择一名玩家：他死亡。',
            '13': 'demon',
          },
        },
        { name: '戊', role: 'totally_unknown_homebrew' },
        { name: '空座', role: {} },
      ],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'zh-CN',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.autoAssembledScript).toBe(true)
    expect(res.scriptChanged).toBe(true)
    expect(res.unresolvedRoleCount).toBe(1)
    expect(res.scriptSnapshot.name).toBe('黑水异闻')
    expect(res.scriptSnapshot.author).toBe('匿名作者')

    const byId = new Map(res.scriptSnapshot.roles.map((r) => [r.id, r]))
    expect(byId.get('clockmaker')?.name).toBe('钟表匠')
    expect(byId.get('empath')?.name).toBe('共情者')
    expect(byId.get('drunk')?.name).toBe('酒鬼')
    expect(byId.get('noble')?.name).toBe('贵族')
    expect(byId.get('fanggu')?.name).toBe('方古')
    expect(byId.get('djinn')?.faction).toBe('fabled')
    expect(byId.get('houserule')).toMatchObject({
      name: '房规传奇',
      faction: 'fabled',
    })
    expect(byId.has('storyteller')).toBe(false)
    expect(byId.get('stargazer')).toMatchObject({
      name: '观星者',
      faction: 'townsfolk',
      firstNight: 18,
    })
    expect(byId.get('abysslord')).toMatchObject({
      name: '深渊领主',
      faction: 'demon',
      imageUrl: 'https://img.example.com/abyss.png',
    })

    expect(res.demonBluffRoleIds).toEqual(['noble', 'fanggu'])
    expect(res.cognitiveOverrideCount).toBe(1)
    expect(res.seats.map((s) => s.player)).toEqual([
      { name: '甲', roleId: 'clockmaker' },
      { name: '乙', roleId: 'empath', cognitiveOverrideRoleId: 'drunk' },
      { name: '丙', roleId: 'stargazer' },
      { name: '丁', roleId: 'abysslord' },
      { name: '戊' },
      { name: '空座' },
    ])
    expect(res.seats[4]?.unresolvedRoleLabel).toBe('totally_unknown_homebrew')
    expect(res.warnings.some((w) => w.includes('自动拼装'))).toBe(true)
  })

  it('falls back to currentScript only when zero roles can be resolved from an unknown custom edition', () => {
    const payload = JSON.stringify({
      edition: { id: 'custom', name: '全未知剧本' },
      players: [
        { name: '甲', role: 'unknown_role_alpha' },
        { name: '乙', role: { id: 'unknown_role_beta' } },
      ],
    })

    const res = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'en',
    })

    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.autoAssembledScript).toBe(false)
    expect(res.scriptChanged).toBe(false)
    expect(res.scriptSnapshot.id).toBe('tb')
    expect(res.unresolvedRoleCount).toBe(2)
    expect(res.seats.map((s) => s.unresolvedRoleLabel)).toEqual([
      'unknown_role_alpha',
      'unknown_role_beta',
    ])
    expect(res.warnings.some((w) => w.includes('keeping current script'))).toBe(true)
  })

  it('auto-merges valid out-of-script seat and bluff roles into matched official scripts instead of dropping seats', () => {
    const originalTbLength = tbScript.roles.length
    const payload = JSON.stringify({
      edition: { id: 'tb' },
      bluffs: ['chef', 'noble'],
      players: [
        { name: '甲', role: 'washerwoman' },
        { name: '乙', role: 'bonecollector' },
        { name: '丙', role: '方古' },
        {
          name: '丁',
          role: {
            id: 'extra_traveler',
            name: '自制旅者',
            team: 'traveler',
            ability: '每个白天可以发动一次能力。',
          },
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

    expect(res.autoAssembledScript).toBe(false)
    expect(res.unresolvedRoleCount).toBe(0)
    expect(res.scriptChanged).toBe(true)
    expect(tbScript.roles.length).toBe(originalTbLength)
    expect(res.scriptSnapshot.roles.length).toBe(originalTbLength + 4)
    expect(res.seats.map((s) => s.player.roleId)).toEqual([
      'washerwoman',
      'bonecollector',
      'fanggu',
      'extratraveler',
    ])
    expect(res.demonBluffRoleIds).toEqual(['chef', 'noble'])
    expect(res.warnings.some((w) => w.includes('剧本外角色'))).toBe(true)

    const enRes = parseGrimoireStateJsonText(payload, {
      currentScript: tbScript,
      savedScripts: [],
      locale: 'en',
    })
    expect(enRes.ok).toBe(true)
    if (enRes.ok) {
      expect(enRes.warnings.some((w) => w.includes('Auto-merged 4 out-of-script'))).toBe(true)
    }
  })

  it('preserves standard official edition and saved local script priority before synthesis', () => {
    const savedCustom = {
      id: 'saved-night-watch',
      name: '守夜人手记',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' as const },
        id: 'saved-night-watch',
        name: '守夜人手记',
        roles: [
          { id: 'clockmaker', name: '钟表匠', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'noble', name: '贵族', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'witch', name: '女巫', faction: 'minion' as const, source: 'official' as const },
          { id: 'fanggu', name: '方古', faction: 'demon' as const, source: 'official' as const },
        ],
      },
    }

    // 1. Official edition priority
    const officialRes = parseGrimoireStateJsonText(
      JSON.stringify({
        edition: { id: 'snv' },
        roles: [],
        players: [{ name: '甲', role: 'savant' }],
      }),
      {
        currentScript: tbScript,
        savedScripts: [savedCustom],
        locale: 'zh-CN',
      },
    )
    expect(officialRes.ok).toBe(true)
    if (officialRes.ok) {
      expect(officialRes.autoAssembledScript).toBe(false)
      expect(officialRes.unresolvedRoleCount).toBe(0)
      expect(officialRes.scriptSnapshot.id).toBe('snv')
      expect(officialRes.scriptSnapshot.roles.length).toBeGreaterThan(20)
    }

    // 2. Saved local script priority (with empty roles) + out-of-script traveler merge
    const savedRes = parseGrimoireStateJsonText(
      JSON.stringify({
        edition: { id: 'custom', name: '守夜人手记' },
        roles: [],
        players: [
          { name: '甲', role: 'clockmaker' },
          { name: '乙', role: 'fanggu' },
          { name: '丙', role: 'voudon' },
        ],
      }),
      {
        currentScript: tbScript,
        savedScripts: [savedCustom],
        locale: 'zh-CN',
      },
    )
    expect(savedRes.ok).toBe(true)
    if (savedRes.ok) {
      expect(savedRes.autoAssembledScript).toBe(false)
      expect(savedRes.unresolvedRoleCount).toBe(0)
      expect(savedRes.scriptSnapshot.meta?.savedScriptId).toBe('saved-night-watch')
      // All 4 saved roles preserved + 1 auto-merged traveler
      expect(savedRes.scriptSnapshot.roles.map((r) => r.id)).toEqual([
        'clockmaker',
        'noble',
        'witch',
        'fanggu',
        'voudon',
      ])
      expect(savedRes.seats.map((s) => s.player.roleId)).toEqual([
        'clockmaker',
        'fanggu',
        'voudon',
      ])
    }
  })
})
