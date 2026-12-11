import { describe, expect, it } from 'vitest'
import {
  cleanRoleId,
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
})
