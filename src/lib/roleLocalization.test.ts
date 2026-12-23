import { afterEach, describe, expect, it } from 'vitest'
import type { RoleDef, ScriptSnapshot } from '@/domain'
import { officialRoleLibrary } from '@/adapters/script'
import { setAppLocale } from '@/i18n'
import {
  localizeRoleDef,
  localizeScriptAuthor,
  localizeScriptLogoUrl,
  localizeScriptName,
} from './roleLocalization'

describe('roleLocalization bilingual logos, authors, and role icons', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('switches official script logos bidirectionally between zh-CN and en across all 5 editions', () => {
    const editionIds = ['tb', 'bmr', 'snv', 'ngj', 'luf'] as const
    for (const editionId of editionIds) {
      const zhSnapshot = officialRoleLibrary.buildEditionSnapshot(editionId, 'zh-CN')
      const enSnapshot = officialRoleLibrary.buildEditionSnapshot(editionId, 'en')

      expect(zhSnapshot.logoUrl).toMatch(/^https:\/\/oss\.gstonegames\.com\//)
      expect(enSnapshot.logoUrl).toBeTruthy()
      expect(enSnapshot.logoUrl).not.toBe(zhSnapshot.logoUrl)

      expect(localizeScriptLogoUrl(zhSnapshot, 'en')).toBe(enSnapshot.logoUrl)
      expect(localizeScriptLogoUrl(enSnapshot, 'zh-CN')).toBe(zhSnapshot.logoUrl)
      expect(localizeScriptName(zhSnapshot, 'en')).toBe(enSnapshot.name)
      expect(localizeScriptName(enSnapshot, 'zh-CN')).toBe(zhSnapshot.name)
    }

    const ngjEn = officialRoleLibrary.buildEditionSnapshot('ngj', 'en')
    expect(ngjEn.logoUrl).toMatch(/^data:image\/svg\+xml;base64,/)
  })

  it('preserves custom script logos and logo-less snapshots while switching official-logo JSON snapshots', () => {
    const customWithLogo: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'tb',
      name: '暗流涌动',
      logoUrl: 'https://example.com/custom-tb.png',
      roles: [],
    }
    expect(localizeScriptLogoUrl(customWithLogo, 'en')).toBe(
      'https://example.com/custom-tb.png',
    )

    const customWithoutLogo: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'tb',
      name: '暗流涌动',
      roles: [],
    }
    expect(localizeScriptLogoUrl(customWithoutLogo, 'en')).toBeUndefined()

    const zhOfficialJson: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'luf',
      name: '窃窃私语',
      logoUrl:
        'https://oss.gstonegames.com/static/image/team/202206/c_8013445915561_50d8c906.jpg',
      roles: [],
    }
    expect(localizeScriptLogoUrl(zhOfficialJson, 'en')).toBe(
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/luf.png',
    )
  })

  it('switches official role imageUrl bidirectionally while keeping undefined or custom icons intact', () => {
    const zhWasher = officialRoleLibrary.getRoleSync('washerwoman', 'zh-CN')!
    const enWasher = officialRoleLibrary.getRoleSync('washerwoman', 'en')!

    expect(zhWasher.imageUrl).toMatch(/^https:\/\/oss\.gstonegames\.com\//)
    expect(enWasher.imageUrl).toBe(
      'https://wiki.bloodontheclocktower.com/images/8/85/Icon_washerwoman.png',
    )

    expect(localizeRoleDef(zhWasher, 'en').imageUrl).toBe(enWasher.imageUrl)
    expect(localizeRoleDef(enWasher, 'zh-CN').imageUrl).toBe(zhWasher.imageUrl)

    const iconlessOfficial: RoleDef = {
      id: 'washerwoman',
      name: '洗衣妇',
      faction: 'townsfolk',
      source: 'official',
    }
    expect(localizeRoleDef(iconlessOfficial, 'en').imageUrl).toBeUndefined()

    const customIconOfficial: RoleDef = {
      id: 'washerwoman',
      name: '洗衣妇',
      faction: 'townsfolk',
      imageUrl: 'https://example.com/my-washer.png',
      source: 'official',
    }
    expect(localizeRoleDef(customIconOfficial, 'en').imageUrl).toBe(
      'https://example.com/my-washer.png',
    )
  })

  it('resolves official and custom script authors cleanly', () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    expect(localizeScriptAuthor(tb, 'en')).toBe('The Pandemonium Institute')

    const customScript: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'homebrew',
      name: '自制剧本',
      meta: { creator: '说书人阿流' },
      roles: [],
    }
    expect(localizeScriptAuthor(customScript, 'en')).toBe('说书人阿流')
  })

  it('localizes all-roles collection metadata and non-core official role icons cleanly', () => {
    const zhAll = officialRoleLibrary.buildEditionSnapshot('all-roles', 'zh-CN')
    const enAll = officialRoleLibrary.buildEditionSnapshot('all-roles', 'en')

    expect(localizeScriptName(zhAll, 'en')).toBe('All Official Roles')
    expect(localizeScriptName(enAll, 'zh-CN')).toBe('全角色合集')
    expect(localizeScriptAuthor(zhAll, 'en')).toBe('Official Complete Catalog')
    expect(localizeScriptAuthor(enAll, 'zh-CN')).toBe('官方收录全集')
    expect(localizeScriptLogoUrl(zhAll, 'en')).toBeUndefined()

    const zhLilMonsta = officialRoleLibrary.getRoleSync('lilmonsta', 'zh-CN')!
    const enLilMonsta = officialRoleLibrary.getRoleSync('lilmonsta', 'en')!
    expect(zhLilMonsta.imageUrl).toMatch(/^https:\/\/clocktower-wiki\.gstonegames\.com\//)
    expect(enLilMonsta.imageUrl).toMatch(/^https:\/\/wiki\.bloodontheclocktower\.com\//)
    expect(localizeRoleDef(zhLilMonsta, 'en').imageUrl).toBe(enLilMonsta.imageUrl)
    expect(localizeRoleDef(enLilMonsta, 'zh-CN').imageUrl).toBe(zhLilMonsta.imageUrl)

    const zhLimao = officialRoleLibrary.getRoleSync('limao', 'zh-CN')!
    expect(localizeRoleDef(zhLimao, 'en').imageUrl).toBe(zhLimao.imageUrl)
  })
})
