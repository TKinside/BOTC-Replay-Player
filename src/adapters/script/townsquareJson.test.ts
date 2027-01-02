import { describe, expect, it } from 'vitest'
import {
  cleanRoleId,
  expandCompressedTownsquareRole,
  mapTeamToFaction,
  parseTownsquareScript,
  parseTownsquareScriptText,
  resolveScriptAuthor,
  resolveScriptLogoUrl,
} from './townsquareJson'
import type { RoleDef } from '@/domain'

const stubOfficial: RoleDef[] = [
  {
    id: 'washerwoman',
    name: '洗衣妇',
    faction: 'townsfolk',
    ability: '官方洗衣妇能力',
    source: 'official',
  },
  {
    id: 'imp',
    name: '小恶魔',
    faction: 'demon',
    ability: '官方小恶魔能力',
    source: 'official',
  },
]

function resolveOfficial(id: string): RoleDef | undefined {
  return stubOfficial.find((r) => r.id === id)
}

describe('TownsquareScriptAdapter', () => {
  it('runs without DOM', () => {
    expect(typeof document).toBe('undefined')
  })

  it('cleans role ids like townsquare', () => {
    expect(cleanRoleId('Washer-Woman')).toBe('washerwoman')
    expect(cleanRoleId('Scarlet Woman!')).toBe('scarletwoman')
  })

  it('normalizes traveller spelling to traveler', () => {
    expect(mapTeamToFaction('traveller')).toBe('traveler')
    expect(mapTeamToFaction('traveler')).toBe('traveler')
  })

  it('rejects non-array top level', () => {
    const result = parseTownsquareScript({ id: 'tb' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors[0]).toMatch(/数组/)
  })

  it('parses _meta + string ids and merges official definitions', () => {
    const result = parseTownsquareScript(
      [
        { id: '_meta', name: '暗流涌动', author: 'TPI' },
        'washerwoman',
        'imp',
      ],
      { resolveOfficial },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.snapshot.name).toBe('暗流涌动')
    expect(result.snapshot.author).toBe('TPI')
    expect(result.snapshot.origin.kind).toBe('townsquare-json')
    const ww = result.snapshot.roles.find((r) => r.id === 'washerwoman')
    expect(ww?.name).toBe('洗衣妇')
    expect(ww?.ability).toBe('官方洗衣妇能力')
    expect(ww?.faction).toBe('townsfolk')
  })

  it('keeps custom roles from full objects', () => {
    const result = parseTownsquareScript(
      [
        { id: '_meta', name: '自制本' },
        {
          id: 'coffeebean',
          name: '咖啡豆',
          team: 'townsfolk',
          ability: '每个夜晚喝一口咖啡。',
          image: 'https://example.com/coffee.png',
        },
        'imp',
      ],
      { resolveOfficial },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const custom = result.snapshot.roles.find((r) => r.id === 'coffeebean')
    expect(custom).toMatchObject({
      name: '咖啡豆',
      faction: 'townsfolk',
      ability: '每个夜晚喝一口咖啡。',
      imageUrl: 'https://example.com/coffee.png',
      source: 'script-json',
    })
    expect(result.snapshot.roles.find((r) => r.id === 'imp')?.name).toBe(
      '小恶魔',
    )
  })

  it('accepts traveller team on custom roles', () => {
    const result = parseTownsquareScript(
      [
        {
          id: 'wanderer',
          name: '游荡者',
          team: 'traveller',
          ability: '旅人占位。',
        },
      ],
      { resolveOfficial },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.snapshot.roles[0]?.faction).toBe('traveler')
  })

  it('extracts script logoUrl from _meta.logo or _meta.image and supports array role image', () => {
    const withLogo = parseTownsquareScript(
      [
        {
          id: '_meta',
          name: '暗流涌动',
          logo: 'https://example.com/tb-title.png',
        },
        {
          id: 'custom_hero',
          name: '测试角色',
          team: 'townsfolk',
          image: [
            'https://example.com/hero-good.png',
            'https://example.com/hero-evil.png',
          ],
        },
      ],
      { resolveOfficial },
    )
    expect(withLogo.ok).toBe(true)
    if (!withLogo.ok) return
    expect(withLogo.snapshot.logoUrl).toBe('https://example.com/tb-title.png')
    expect(resolveScriptLogoUrl(withLogo.snapshot)).toBe(
      'https://example.com/tb-title.png',
    )
    expect(withLogo.snapshot.roles[0]?.imageUrl).toBe(
      'https://example.com/hero-good.png',
    )

    const withMetaFallback = {
      ...withLogo.snapshot,
      logoUrl: undefined,
      meta: { image: 'https://example.com/fallback-cover.webp' },
    }
    expect(resolveScriptLogoUrl(withMetaFallback)).toBe(
      'https://example.com/fallback-cover.webp',
    )
  })

  it('parses firstNight and otherNight from role objects, _meta arrays, and official fallback', () => {
    const officialWithOrder: RoleDef[] = [
      {
        id: 'washerwoman',
        name: '洗衣妇',
        faction: 'townsfolk',
        firstNight: 32,
        source: 'official',
      },
      {
        id: 'imp',
        name: '小恶魔',
        faction: 'demon',
        otherNight: 24,
        source: 'official',
      },
    ]
    const result = parseTownsquareScript(
      [
        {
          id: '_meta',
          name: '夜序本',
          firstNight: ['custom_meta', 'washerwoman'],
          otherNight: ['custom_meta'],
        },
        'washerwoman',
        {
          id: 'imp',
          name: '静音恶魔',
          team: 'demon',
          otherNight: 0,
        },
        {
          id: 'custom_num',
          name: '数字夜序',
          team: 'minion',
          firstNight: 11,
          otherNight: '15',
        },
        {
          id: 'custom_meta',
          name: 'Meta夜序',
          team: 'townsfolk',
        },
      ],
      { resolveOfficial: (id) => officialWithOrder.find((r) => r.id === id) },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const byId = new Map(result.snapshot.roles.map((r) => [r.id, r]))
    expect(byId.get('washerwoman')?.firstNight).toBe(32)
    expect(byId.get('imp')?.otherNight).toBeUndefined()
    expect(byId.get('customnum')?.firstNight).toBe(11)
    expect(byId.get('customnum')?.otherNight).toBe(15)
    expect(byId.get('custommeta')?.firstNight).toBe(1)
    expect(byId.get('custommeta')?.otherNight).toBe(1)
  })

  it('parseText handles invalid JSON', () => {
    const result = parseTownsquareScriptText('{nope')
    expect(result.ok).toBe(false)
  })

  it('extracts and resolves script author from _meta (author/creator/designer) and handles whitespace', () => {
    const withAuthor = parseTownsquareScript(
      [
        { id: '_meta', name: '作者本', author: '  说书人阿流  ' },
        'washerwoman',
      ],
      { resolveOfficial },
    )
    expect(withAuthor.ok).toBe(true)
    if (!withAuthor.ok) return
    expect(withAuthor.snapshot.author).toBe('说书人阿流')
    expect(resolveScriptAuthor(withAuthor.snapshot)).toBe('说书人阿流')

    expect(
      resolveScriptAuthor({
        author: '   ',
        meta: { creator: '  Creator A  ' },
      }),
    ).toBe('Creator A')
    expect(
      resolveScriptAuthor({
        author: undefined,
        meta: { designer: 'Designer B' },
      }),
    ).toBe('Designer B')
    expect(
      resolveScriptAuthor({ author: '   ', meta: { author: '' } }),
    ).toBeUndefined()
  })

  it('expands compressed numeric-keyed roles from both limpy01/townsquare and bra1n/townsquare', () => {
    const limpyRole = expandCompressedTownsquareRole({
      '0': 'debtor',
      '1': '负债人',
      '2': 'https://img.example/debtor.png',
      '3': '你的能力文本',
      '5': 12500,
      '7': 16000,
      '11': [{ id: 'imp', reason: '相克说明' }],
      '12': true,
      '13': 'outsider',
    })
    expect(limpyRole).toMatchObject({
      id: 'debtor',
      name: '负债人',
      team: 'outsider',
      setup: true,
      firstNight: 12500,
      otherNight: 16000,
    })

    const bra1nRole = expandCompressedTownsquareRole({
      '0': 'homebrew_minion',
      '1': '自制爪牙',
      '11': true,
      '12': 'minion',
    })
    expect(bra1nRole).toMatchObject({
      id: 'homebrew_minion',
      name: '自制爪牙',
      team: 'minion',
      setup: true,
    })

    const omittedTeam = expandCompressedTownsquareRole({
      '0': 'astronomer',
      '1': '天文学家',
      '3': '每个夜晚，你要选择一名玩家……',
    })
    expect(omittedTeam.team).toBe('townsfolk')
  })

  it('resolves bare Experimental / 华灯初上 official IDs via wiki fallback and inherits official imageUrl', () => {
    const result = parseTownsquareScript([
      { id: '_meta', name: '混编测试本' },
      { id: 'mathematician' },
      { id: 'noble' },
      { id: 'langzhong' },
    ])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings).toEqual([])
    const byId = new Map(result.snapshot.roles.map((r) => [r.id, r]))
    expect(byId.get('mathematician')).toMatchObject({
      name: '数学家',
      faction: 'townsfolk',
    })
    expect(byId.get('mathematician')?.imageUrl).toMatch(/^https:\/\//)
    expect(byId.get('noble')).toMatchObject({
      name: '贵族',
      faction: 'townsfolk',
    })
    expect(byId.get('langzhong')).toMatchObject({
      name: '郎中',
      faction: 'townsfolk',
    })
  })

  it('extracts normalized _meta.version onto ScriptSnapshot.version', () => {
    const withVersion = parseTownsquareScript([
      { id: '_meta', name: '测试版本剧本', version: '  v2.3\nBeta  ' },
      'washerwoman',
      'imp',
    ])
    expect(withVersion.ok).toBe(true)
    if (withVersion.ok) {
      expect(withVersion.snapshot.version).toBe('v2.3 Beta')
    }

    const blankVersion = parseTownsquareScript([
      { id: '_meta', name: '测试空版本', version: '   ' },
      'imp',
    ])
    expect(blankVersion.ok).toBe(true)
    if (blankVersion.ok) {
      expect(blankVersion.snapshot.version).toBeUndefined()
    }
  })

  it('resolves bare official Fabled and Loric IDs via wikiSpecialRoles fallback without warnings', () => {
    const result = parseTownsquareScript([
      { id: '_meta', name: '传奇测试剧本' },
      'imp',
      'angel',
      'djinn',
      'bootlegger',
      'spirit_of_ivory',
      { id: 'ferryman' },
      {
        id: 'loric_moon_seal',
        name: '月印奇遇',
        team: 'loric',
        ability: '每晚满月时触发额外效果。',
      },
    ])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.warnings).toEqual([])

    const byId = new Map(result.snapshot.roles.map((r) => [r.id, r]))
    expect(byId.get('angel')).toMatchObject({
      id: 'angel',
      name: '天使',
      faction: 'fabled',
      source: 'official',
    })
    expect(byId.get('angel')?.ability).toBeTruthy()
    expect(byId.get('djinn')).toMatchObject({
      id: 'djinn',
      name: '灯神',
      faction: 'fabled',
      source: 'official',
    })
    expect(byId.get('bootlegger')).toMatchObject({
      id: 'bootlegger',
      name: '私货商人',
      faction: 'loric',
      source: 'official',
    })
    expect(byId.get('spiritofivory')).toMatchObject({
      id: 'spiritofivory',
      name: '圣洁之魂',
      faction: 'fabled',
      source: 'official',
    })
    expect(byId.get('ferryman')).toMatchObject({
      id: 'ferryman',
      name: '摆渡人',
      faction: 'fabled',
      source: 'official',
    })
    expect(byId.get('loricmoonseal')).toMatchObject({
      id: 'loricmoonseal',
      name: '月印奇遇',
      faction: 'loric',
      ability: '每晚满月时触发额外效果。',
    })
  })
})
