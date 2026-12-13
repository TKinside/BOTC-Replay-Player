import { afterEach, describe, expect, it } from 'vitest'
import { setAppLocale } from '@/i18n'
import { WIKI_ROLE_INDEX } from '@/lib/wikiRoleIndex'
import { cleanRoleId } from './normalize'
import { officialRoleLibrary } from './officialRoleLibrary'

describe('OfficialRoleLibrary', () => {
  it('bundles all 5 official editions without DOM', () => {
    expect(typeof document).toBe('undefined')
    const editions = officialRoleLibrary.listEditions()
    expect(editions.map((e) => e.id)).toEqual(['tb', 'bmr', 'snv', 'ngj', 'luf'])

    const tb = officialRoleLibrary.buildEditionSnapshot('tb')
    const bmr = officialRoleLibrary.buildEditionSnapshot('bmr')
    const snv = officialRoleLibrary.buildEditionSnapshot('snv')
    const ngj = officialRoleLibrary.buildEditionSnapshot('ngj')
    const luf = officialRoleLibrary.buildEditionSnapshot('luf')

    expect(tb.name).toBe('暗流涌动')
    expect(tb.roles).toHaveLength(27)
    expect(tb.logoUrl).toMatch(/^https:\/\//)
    expect(tb.roles.find((r) => r.id === 'soldier')?.name).toBe('士兵')
    expect(tb.roles.find((r) => r.id === 'washerwoman')?.imageUrl).toMatch(
      /washerwoman\.png$/,
    )

    expect(bmr.name).toBe('黯月初升')
    expect(bmr.roles).toHaveLength(30)

    expect(snv.name).toBe('梦殒春宵')
    expect(snv.roles).toHaveLength(30)

    expect(ngj.name).toBe('无上愉悦')
    expect(ngj.roles).toHaveLength(11)
    expect(ngj.roles.some((r) => r.faction === 'traveler')).toBe(false)

    expect(luf.name).toBe('窃窃私语')
    expect(luf.roles).toHaveLength(11)
    expect(luf.roles.some((r) => r.faction === 'traveler')).toBe(false)
  })

  it('includes each standard edition travelers and aligns all 94 official IDs with Wiki index', () => {
    const tb = officialRoleLibrary.buildTroubleBrewingSnapshot()
    expect(tb.roles.filter((r) => r.faction === 'traveler')).toHaveLength(5)
    expect(officialRoleLibrary.getRoleSync('gunslinger')?.name).toBe('枪手')
    expect(officialRoleLibrary.getRoleSync('pithag')?.name).toBe('麻脸巫婆')
    expect(officialRoleLibrary.getRoleSync('leviathan')?.name).toBe('利维坦')

    const wikiIds = new Set(WIKI_ROLE_INDEX.roles.map((r) => cleanRoleId(r.id)))
    const allRoles = officialRoleLibrary.listSync()
    expect(allRoles).toHaveLength(94)
    expect(allRoles.every((r) => wikiIds.has(cleanRoleId(r.id)))).toBe(true)
  })
})

describe('OfficialRoleLibrary bilingual support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('returns official English edition titles, logos, and localized roles when locale is en', () => {
    setAppLocale('en', { persist: false })
    const editions = officialRoleLibrary.listEditions('en')
    expect(editions.map((e) => e.name)).toEqual([
      'Trouble Brewing',
      'Bad Moon Rising',
      'Sects & Violets',
      'No Greater Joy',
      'Laissez un Faire',
    ])
    expect(editions.map((e) => e.logoUrl)).toEqual([
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/tb.png',
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/bmr.png',
      'https://wiki.bloodontheclocktower.com/images/4/43/Logo_sects_and_violets.png',
      expect.stringMatching(/^data:image\/svg\+xml;base64,/),
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/luf.png',
    ])

    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'en')
    expect(tb.name).toBe('Trouble Brewing')
    expect(tb.logoUrl).toBe(
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/tb.png',
    )
    expect(tb.meta?.logo).toBe(tb.logoUrl)
    expect(tb.roles.find((r) => r.id === 'soldier')?.name).toBe('Soldier')
    expect(tb.roles.find((r) => r.id === 'washerwoman')?.name).toBe('Washerwoman')
    expect(tb.roles.find((r) => r.id === 'washerwoman')?.imageUrl).toBe(
      'https://wiki.bloodontheclocktower.com/images/8/85/Icon_washerwoman.png',
    )
    expect(officialRoleLibrary.getRoleSync('pithag', 'en')?.name).toBe('Pit-Hag')
    expect(officialRoleLibrary.getRoleSync('leviathan', 'en')?.name).toBe('Leviathan')

    const allEnglishRoles = officialRoleLibrary.listSync('en')
    expect(allEnglishRoles).toHaveLength(94)
    expect(
      allEnglishRoles.every((r) =>
        r.imageUrl?.startsWith('https://wiki.bloodontheclocktower.com/images/'),
      ),
    ).toBe(true)
  })
})
