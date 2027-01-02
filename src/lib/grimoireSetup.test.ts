import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { FABLED_AUTO_IMPORT_PAYLOAD_KEY, type RoleDef } from '@/domain'
import {
  aggregateFrequentPlayerRoster,
  analyzeTableComposition,
  buildFabledAutoImportEvents,
  composeDemonBluffsSetupSnippet,
  composeFabledSetupSnippet,
  findConflictingBluffRoleIds,
  getStandardFactionDistribution,
  isGenericPlaceholderPlayerName,
  listEligibleBluffRoles,
  listOfficialSpecialFabledRoles,
  listScriptFabledRoles,
} from './grimoireSetup'

describe('grimoireSetup helpers', () => {
  it('computes official BOTC base faction distribution from 5 to 15+ players', () => {
    expect(getStandardFactionDistribution(4)).toBeNull()
    expect(getStandardFactionDistribution(5)).toEqual({
      townsfolk: 3,
      outsider: 0,
      minion: 1,
      demon: 1,
    })
    expect(getStandardFactionDistribution(6)).toEqual({
      townsfolk: 3,
      outsider: 1,
      minion: 1,
      demon: 1,
    })
    expect(getStandardFactionDistribution(7)).toEqual({
      townsfolk: 5,
      outsider: 0,
      minion: 1,
      demon: 1,
    })
    expect(getStandardFactionDistribution(9)).toEqual({
      townsfolk: 5,
      outsider: 2,
      minion: 1,
      demon: 1,
    })
    expect(getStandardFactionDistribution(10)).toEqual({
      townsfolk: 7,
      outsider: 0,
      minion: 2,
      demon: 1,
    })
    expect(getStandardFactionDistribution(12)).toEqual({
      townsfolk: 7,
      outsider: 2,
      minion: 2,
      demon: 1,
    })
    expect(getStandardFactionDistribution(15)).toEqual({
      townsfolk: 9,
      outsider: 2,
      minion: 3,
      demon: 1,
    })
    expect(getStandardFactionDistribution(18)).toEqual({
      townsfolk: 9,
      outsider: 2,
      minion: 3,
      demon: 1,
    })
  })

  it('analyzes table composition using trueRole (respecting cognitiveOverrideRoleId) and surfaces setup modifiers', () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    const players = [
      { roleId: 'washerwoman' },
      { roleId: 'librarian' },
      { roleId: 'investigator' },
      // Empath who is actually the Drunk (outsider)
      { roleId: 'empath', cognitiveOverrideRoleId: 'drunk' },
      { roleId: 'recluse' },
      { roleId: 'saint' },
      { roleId: 'baron' },
      { roleId: 'imp' },
    ]

    const analysis = analyzeTableComposition(players, tb.roles, 'zh-CN')
    expect(analysis.totalSeats).toBe(8)
    expect(analysis.nonTravelerCount).toBe(8)
    expect(analysis.unassignedCount).toBe(0)
    expect(analysis.actual).toEqual({
      townsfolk: 3,
      outsider: 3,
      minion: 1,
      demon: 1,
      traveler: 0,
      other: 0,
    })
    expect(analysis.standard).toEqual({
      townsfolk: 5,
      outsider: 1,
      minion: 1,
      demon: 1,
    })
    expect(analysis.setupModifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          roleId: 'baron',
          hint: '+2 外来者',
        }),
      ]),
    )
  })

  it('excludes in-play true & perceived roles from eligible bluffs and detects conflicts', () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    const players = [
      { roleId: 'washerwoman' },
      { roleId: 'empath', cognitiveOverrideRoleId: 'drunk' },
      { roleId: 'imp' },
    ]
    const eligible = listEligibleBluffRoles(tb.roles, players, 'zh-CN')
    const eligibleIds = new Set(eligible.map((r) => r.id))
    expect(eligibleIds.has('washerwoman')).toBe(false)
    expect(eligibleIds.has('empath')).toBe(false)
    expect(eligibleIds.has('drunk')).toBe(false)
    expect(eligibleIds.has('imp')).toBe(false)
    expect(eligibleIds.has('chef')).toBe(true)
    expect(eligibleIds.has('butler')).toBe(true)

    const conflicts = findConflictingBluffRoleIds(
      ['chef', 'empath', 'saint'],
      players,
    )
    expect([...conflicts]).toEqual(['empath'])
  })

  it('formats bilingual demon bluff setup snippets using role tokens', () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    expect(composeDemonBluffsSetupSnippet(['chef', 'slayer', 'unknown'], tb.roles, 'zh-CN')).toBe(
      '恶魔伪装：@@chef、@@slayer。',
    )
    expect(composeDemonBluffsSetupSnippet(['chef', 'slayer'], tb.roles, 'en')).toBe(
      'Demon bluffs: @@chef, @@slayer.',
    )
    expect(composeDemonBluffsSetupSnippet([], tb.roles, 'zh-CN')).toBe('')
  })

  it('filters placeholder names and aggregates frequent player roster + last match remainder', () => {
    expect(isGenericPlaceholderPlayerName('1号玩家')).toBe(true)
    expect(isGenericPlaceholderPlayerName('座位 3')).toBe(true)
    expect(isGenericPlaceholderPlayerName('Player 2')).toBe(true)
    expect(isGenericPlaceholderPlayerName('阿徒')).toBe(false)

    const roster = aggregateFrequentPlayerRoster(
      [
        {
          id: 'cur',
          title: '当前',
          updatedAt: '2026-12-15T10:00:00.000Z',
          players: [{ id: 'a', seatIndex: 0, name: '阿徒' }],
        },
        {
          id: 'm-latest',
          title: '上一局',
          updatedAt: '2026-12-14T10:00:00.000Z',
          players: [
            { id: '1', seatIndex: 0, name: '阿徒' },
            { id: '2', seatIndex: 1, name: '小果' },
            { id: '3', seatIndex: 2, name: '3号玩家' },
            { id: '4', seatIndex: 3, name: '大橘' },
          ],
        },
        {
          id: 'm-older',
          title: '较早一局',
          updatedAt: '2026-12-10T10:00:00.000Z',
          players: [
            { id: '5', seatIndex: 0, name: '小果' },
            { id: '6', seatIndex: 1, name: '老王' },
          ],
        },
      ],
      'cur',
      ['阿徒'],
    )

    expect(roster.lastMatchNames).toEqual(['阿徒', '小果', '大橘'])
    expect(roster.lastMatchRemainingNames).toEqual(['小果', '大橘'])
    expect(roster.frequentPlayers[0]).toMatchObject({
      name: '小果',
      count: 2,
      alreadySeated: false,
    })
    expect(
      roster.frequentPlayers.find((p) => p.name === '阿徒')?.alreadySeated,
    ).toBe(true)
    expect(roster.frequentPlayers.some((p) => p.name === '3号玩家')).toBe(false)
  })

  it('extracts script Fabled/Loric roles, composes per-line ability snippets with official fallbacks, and builds auto-import event drafts', () => {
    const scriptRoles: RoleDef[] = [
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
      {
        id: 'bootlegger',
        name: '私货商人',
        faction: 'loric',
        source: 'script-json',
        // No ability on script role -> falls back to official localized ability
      },
      {
        id: 'djinn',
        name: '灯神',
        faction: 'fabled',
        ability: '自定义相克规则：所有玩家额外投票一次。',
        source: 'script-json',
      },
      {
        id: 'custom_fabled',
        name: '自定义传奇',
        faction: 'fabled',
        ability: '每晚说书人宣布一条线索。',
        source: 'script-json',
      },
    ]

    const extracted = listScriptFabledRoles(scriptRoles, 'zh-CN')
    expect(extracted.map((r) => r.id)).toEqual([
      'bootlegger',
      'djinn',
      'custom_fabled',
    ])
    expect(listOfficialSpecialFabledRoles('zh-CN').length).toBeGreaterThanOrEqual(20)

    const zhSnippet = composeFabledSetupSnippet(
      ['bootlegger', 'djinn', 'custom_fabled', 'nonexistent'],
      scriptRoles,
      'zh-CN',
    )
    const zhLines = zhSnippet.split('\n')
    expect(zhLines).toHaveLength(3)
    expect(zhLines[0]).toMatch(/^@@bootlegger：.+自制/)
    expect(zhLines[1]).toBe('@@djinn：自定义相克规则：所有玩家额外投票一次。')
    expect(zhLines[2]).toBe('@@custom_fabled：每晚说书人宣布一条线索。')

    const enSnippet = composeFabledSetupSnippet(
      ['bootlegger', 'sentinel'],
      scriptRoles,
      'en',
    )
    const enLines = enSnippet.split('\n')
    expect(enLines).toHaveLength(2)
    expect(enLines[0]).toMatch(/^@@bootlegger: .+/)
    expect(enLines[1]).toMatch(/^@@sentinel: .+Outsider/i)

    const drafts = buildFabledAutoImportEvents(
      ['bootlegger', 'djinn'],
      scriptRoles,
      'phase-setup',
      'zh-CN',
    )
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      typeId: 'announce',
      phaseId: 'phase-setup',
      payload: {
        [FABLED_AUTO_IMPORT_PAYLOAD_KEY]: true,
        fabledRoleIds: ['bootlegger', 'djinn'],
      },
    })
    expect(drafts[0]?.text.split('\n')).toHaveLength(2)
    expect(buildFabledAutoImportEvents(['bootlegger'], scriptRoles, '', 'zh-CN')).toEqual([])

    // Legacy snapshot compatibility: bare official Fabled/Loric IDs stored with faction: 'unknown'
    const legacyRoles: RoleDef[] = [
      { id: 'angel', name: 'angel', faction: 'unknown', source: 'script-json' },
      { id: 'djinn', name: 'djinn', faction: 'unknown', source: 'script-json' },
      { id: 'bootlegger', name: 'bootlegger', faction: 'unknown', source: 'script-json' },
      { id: 'mystery_homebrew', name: 'mystery_homebrew', faction: 'unknown', source: 'script-json' },
    ]
    const rescued = listScriptFabledRoles(legacyRoles, 'zh-CN')
    expect(rescued.map((r) => [r.id, r.faction, r.name])).toEqual([
      ['angel', 'fabled', '天使'],
      ['djinn', 'fabled', '灯神'],
      ['bootlegger', 'loric', '私货商人'],
    ])
    expect(rescued.every((r) => Boolean(r.ability))).toBe(true)
  })
})
