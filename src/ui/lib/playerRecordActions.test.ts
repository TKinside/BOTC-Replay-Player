import { describe, expect, it } from 'vitest'
import {
  ALIGNMENT_CHANGE_OPTIONS,
  appendRecordSnippet,
  CHOOSE_NOTE_PRESETS,
  CHOOSE_OPTIONS,
  composeChooseSnippet,
  composeClaimRoleSnippet,
  composeDeathReviveSnippet,
  composeGainAbilitySnippet,
  composeLearnSnippet,
  composeMadnessSnippet,
  composeNominateExecuteSnippet,
  composeRoleChangeSnippet,
  composeStatusAnomalySnippet,
  DEATH_REVIVE_CATEGORIES,
  DEATH_REVIVE_OPTIONS,
  formatRecordFinalText,
  isPlayerRecordActionId,
  LEARN_NUMBER_SUFFIX_PRESETS,
  LEARN_OPTIONS,
  LEARN_PLAYERS_NOTE_PRESETS,
  LEARN_ROLES_NOTE_PRESETS,
  LEARN_YES_NO_NOTE_PRESETS,
  MADNESS_OPTIONS,
  mergeRecordIcons,
  normalizeCustomStatusLabel,
  PLAYER_RECORD_ACTIONS,
  ROLE_CHANGE_OPTIONS,
  STATUS_ANOMALY_GROUPS,
  STATUS_ANOMALY_OPTIONS,
} from './playerRecordActions'

describe('composeNominateExecuteSnippet', () => {
  it('nominates a player with vote count', () => {
    expect(
      composeNominateExecuteSnippet({
        actorName: '兼葭',
        optionId: 'nominate-player-with-votes',
        targetName: '凉下',
        votes: 8,
      }),
    ).toBe('兼葭提名了凉下（8票）')
  })

  it('nominates a player without votes', () => {
    expect(
      composeNominateExecuteSnippet({
        actorName: '兼葭',
        optionId: 'nominate-player-no-votes',
        targetName: '凉下',
      }),
    ).toBe('兼葭提名了凉下')
  })

  it('handles storyteller (with votes) / voted / executed', () => {
    expect(
      composeNominateExecuteSnippet({
        actorName: '兼葭',
        optionId: 'nominate-storyteller',
        votes: 5,
      }),
    ).toBe('兼葭提名了说书人（5票）')
    expect(
      composeNominateExecuteSnippet({
        actorName: '兼葭',
        optionId: 'nominate-storyteller',
      }),
    ).toBe('兼葭提名了说书人（0票）')
    expect(
      composeNominateExecuteSnippet({
        actorName: '小黑',
        optionId: 'voted',
      }),
    ).toBe('小黑投了票')
    expect(
      composeNominateExecuteSnippet({
        actorName: '满城雪',
        optionId: 'executed-simple',
      }),
    ).toBe('满城雪被处决了')
  })

  it('includes voter list when voterNames are supplied for player and storyteller nominations', () => {
    expect(
      composeNominateExecuteSnippet({
        actorName: '@#p1',
        optionId: 'nominate-player-with-votes',
        targetName: '@#p2',
        votes: 3,
        voterNames: ['@#p1', '@#p3', '@#p4'],
      }),
    ).toBe('@#p1提名了@#p2（3票，投票：@#p1、@#p3、@#p4）')

    expect(
      composeNominateExecuteSnippet({
        actorName: '@#p1',
        optionId: 'nominate-storyteller',
        votes: 2,
        voterNames: ['@#p2', '@#p3'],
      }),
    ).toBe('@#p1提名了说书人（2票，投票：@#p2、@#p3）')
  })

  it('supports negative vote counts for both player and storyteller nominations', () => {
    expect(
      composeNominateExecuteSnippet({
        actorName: '@#p1',
        optionId: 'nominate-player-with-votes',
        targetName: '@#p2',
        votes: -1,
      }),
    ).toBe('@#p1提名了@#p2（-1票）')

    expect(
      composeNominateExecuteSnippet({
        actorName: '@#p1',
        optionId: 'nominate-storyteller',
        votes: -2,
        voterNames: ['@#p3'],
      }),
    ).toBe('@#p1提名了说书人（-2票，投票：@#p3）')
  })
})

describe('STATUS_ANOMALY_OPTIONS', () => {
  it('renames the main menu entry to 状态异常（中毒/醉酒/疯狂等） and merges 疯狂 into it', () => {
    expect(
      PLAYER_RECORD_ACTIONS.find((a) => a.id === 'poison-drunk')?.label,
    ).toBe('状态异常（中毒/醉酒/疯狂等）')
    expect(PLAYER_RECORD_ACTIONS.find((a) => a.id === 'mad')).toBeUndefined()
    expect(isPlayerRecordActionId('mad')).toBe(true)
  })

  it('lists fixed statuses plus madness sub-menu and custom grouped cleanly', () => {
    expect(STATUS_ANOMALY_OPTIONS.map((o) => o.id)).toEqual([
      'poisoned',
      'drunk',
      'mad',
      'recover-poison',
      'recover-drunk',
      'recover-mad',
      'custom-status',
    ])
    expect(
      STATUS_ANOMALY_OPTIONS.find((o) => o.id === 'mad')?.opensMadnessMenu,
    ).toBe(true)
    expect(
      STATUS_ANOMALY_OPTIONS.find((o) => o.id === 'custom-status')
        ?.needsCustomText,
    ).toBe(true)
    expect(STATUS_ANOMALY_GROUPS.map((g) => g.id)).toEqual([
      'apply',
      'recover',
      'custom',
    ])
    expect(
      STATUS_ANOMALY_GROUPS.find((g) => g.id === 'apply')?.options.map(
        (o) => o.id,
      ),
    ).toEqual(['poisoned', 'drunk', 'mad'])
  })
})

describe('composeStatusAnomalySnippet', () => {
  it('writes fixed status phrases', () => {
    expect(
      composeStatusAnomalySnippet({
        actorName: '小黑',
        optionId: 'poisoned',
      }),
    ).toBe('小黑中毒了')
    expect(
      composeStatusAnomalySnippet({
        actorName: '小黑',
        optionId: 'drunk',
      }),
    ).toBe('小黑醉酒了')
    expect(
      composeStatusAnomalySnippet({
        actorName: '小黑',
        optionId: 'mad',
      }),
    ).toBe('小黑疯狂了')
    expect(
      composeStatusAnomalySnippet({
        actorName: '小黑',
        optionId: 'recover-poison',
      }),
    ).toBe('小黑恢复健康了（不再中毒）')
    expect(
      composeStatusAnomalySnippet({
        actorName: '小黑',
        optionId: 'recover-drunk',
      }),
    ).toBe('小黑恢复清醒了（不再醉酒）')
    expect(
      composeStatusAnomalySnippet({
        actorName: '小黑',
        optionId: 'recover-mad',
      }),
    ).toBe('小黑恢复正常了（不再疯狂）')
  })

  it('appends free-text custom status and release phrases without altering builtins', () => {
    expect(
      composeStatusAnomalySnippet({
        actorName: '满城雪',
        optionId: 'custom-status',
        customText: '被迷住了',
      }),
    ).toBe('满城雪获得状态：【被迷住了】')
    expect(
      composeStatusAnomalySnippet({
        actorName: '满城雪',
        optionId: 'release-custom-status',
        customText: '被迷住了',
      }),
    ).toBe('满城雪解除状态：【被迷住了】')
    expect(normalizeCustomStatusLabel('【倒吊人】')).toBe('倒吊人')
    expect(normalizeCustomStatusLabel('「被保护」')).toBe('被保护')
    expect(
      composeStatusAnomalySnippet({
        actorName: '满城雪',
        optionId: 'custom-status',
        customText: '【倒吊人】',
      }),
    ).toBe('满城雪获得状态：【倒吊人】')
    expect(
      composeStatusAnomalySnippet(
        {
          actorName: 'Alice',
          optionId: 'custom-status',
          customText: 'Charmed',
        },
        'en',
      ),
    ).toBe('Alice gained status: [Charmed]')
    expect(
      composeStatusAnomalySnippet(
        {
          actorName: 'Alice',
          optionId: 'release-custom-status',
          customText: 'Charmed',
        },
        'en',
      ),
    ).toBe('Alice cleared status: [Charmed]')
    expect(
      composeStatusAnomalySnippet(
        {
          actorName: 'Alice',
          optionId: 'poisoned',
        },
        'en',
      ),
    ).toBe('Alice became poisoned')
  })
})

describe('DEATH_REVIVE_CATEGORIES and DEATH_REVIVE_OPTIONS', () => {
  it('keeps the main menu entry as 死亡/不会死亡/复活', () => {
    expect(
      PLAYER_RECORD_ACTIONS.find((a) => a.id === 'death-revive')?.label,
    ).toBe('死亡/不会死亡/复活')
  })

  it('lists the 3 second-level categories in screenshot order', () => {
    expect(
      DEATH_REVIVE_CATEGORIES.map((c) => ({ id: c.id, label: c.label })),
    ).toEqual([
      { id: 'death', label: '死亡' },
      { id: 'no-death', label: '不会死亡/被处决但不死亡' },
      { id: 'revive', label: '复活' },
    ])
  })

  it('lists third-level options under each category with target flags', () => {
    const byCat = Object.fromEntries(
      DEATH_REVIVE_CATEGORIES.map((c) => [
        c.id,
        c.options.map((o) => ({
          id: o.id,
          label: o.label,
          needsTargetPlayer: o.needsTargetPlayer,
        })),
      ]),
    )

    expect(byCat.death).toEqual([
      { id: 'died', label: '死亡', needsTargetPlayer: false },
      { id: 'died-by-execution', label: '死于处决', needsTargetPlayer: false },
      {
        id: 'died-for-player',
        label: '代替某个玩家死亡',
        needsTargetPlayer: true,
      },
    ])

    expect(byCat['no-death']).toEqual([
      { id: 'no-death', label: '不会死亡', needsTargetPlayer: false },
      {
        id: 'executed-no-death-simple',
        label: '被处决，但不会死亡',
        needsTargetPlayer: false,
      },
    ])

    expect(byCat.revive).toEqual([
      { id: 'revived', label: '复活', needsTargetPlayer: false },
    ])

    expect(DEATH_REVIVE_OPTIONS).toHaveLength(6)
    expect(
      DEATH_REVIVE_OPTIONS.some((o) => /因.*玩家/.test(o.label)),
    ).toBe(false)
  })
})

describe('composeDeathReviveSnippet', () => {
  it('writes fixed death, no-death, and revive phrases', () => {
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died',
      }),
    ).toBe('@#p1死亡了')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died-by-execution',
      }),
    ).toBe('@#p1死于处决')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'no-death',
      }),
    ).toBe('@#p1不会死亡')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'executed-no-death-simple',
      }),
    ).toBe('@#p1被处决，但不会死亡')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'revived',
      }),
    ).toBe('@#p1复活了')
  })

  it('supports unified causePlayerName across all death, no-death, and revive options', () => {
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而死亡了')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died-by-execution',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而死于处决了')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died-for-player',
        targetName: '@#p2',
      }),
    ).toBe('@#p1代替@#p2死亡了')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died-for-player',
        targetName: '@#p2',
        causePlayerName: '@#p3',
      }),
    ).toBe('@#p1因@#p3的能力而代替@#p2死亡了')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'no-death',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而不会死亡')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'executed-no-death-simple',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1被处决，但因@#p2的能力不会死亡')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'revived',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而复活了')
  })

  it('falls back to ? when target player is missing for died-for-player', () => {
    expect(
      composeDeathReviveSnippet({
        actorName: '小黑',
        optionId: 'died-for-player',
      }),
    ).toBe('小黑代替?死亡了')
  })
})

describe('ROLE_CHANGE_OPTIONS and ALIGNMENT_CHANGE_OPTIONS', () => {
  it('keeps the main menu entry as 角色/阵营发生变化', () => {
    expect(
      PLAYER_RECORD_ACTIONS.find((a) => a.id === 'role-change')?.label,
    ).toBe('角色/阵营发生变化')
  })

  it('lists the 3 role/alignment options cleanly without half-width parentheses', () => {
    expect(ROLE_CHANGE_OPTIONS).toEqual([
      {
        id: 'role-only',
        label: '角色变化',
        needsRole: true,
        needsAlignment: false,
      },
      {
        id: 'alignment-only',
        label: '阵营变化',
        needsRole: false,
        needsAlignment: true,
      },
      {
        id: 'role-and-alignment',
        label: '角色和阵营都变化',
        needsRole: true,
        needsAlignment: true,
      },
    ])
  })

  it('lists good, evil, and custom alignment options', () => {
    expect(ALIGNMENT_CHANGE_OPTIONS).toEqual([
      { id: 'good', label: '善良阵营' },
      { id: 'evil', label: '邪恶阵营' },
      { id: 'custom', label: '自定义阵营', needsCustomText: true },
    ])
  })
})

describe('composeRoleChangeSnippet', () => {
  it('writes role-only change', () => {
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-only',
        roleName: '@小恶魔',
      }),
    ).toBe('@#p1现在是@小恶魔')
  })

  it('writes alignment-only changes including custom alignment', () => {
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'alignment-only',
        alignmentId: 'good',
      }),
    ).toBe('@#p1现在是善良阵营')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'alignment-only',
        alignmentId: 'evil',
      }),
    ).toBe('@#p1现在是邪恶阵营')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'alignment-only',
        alignmentId: 'custom',
        customAlignment: '中立',
      }),
    ).toBe('@#p1现在是中立阵营')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'alignment-only',
        alignmentId: 'custom',
        customAlignment: '中立阵营',
      }),
    ).toBe('@#p1现在是中立阵营')
  })

  it('writes combined role and alignment changes', () => {
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-and-alignment',
        roleName: '@红唇女郎',
        alignmentId: 'good',
      }),
    ).toBe('@#p1现在是善良阵营的@红唇女郎')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-and-alignment',
        roleName: '@士兵',
        alignmentId: 'evil',
      }),
    ).toBe('@#p1现在是邪恶阵营的@士兵')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-and-alignment',
        roleName: '@酒鬼',
        alignmentId: 'custom',
        customAlignment: '中立',
      }),
    ).toBe('@#p1现在是中立阵营的@酒鬼')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-and-alignment',
        roleName: '@酒鬼',
        alignmentId: 'custom',
        customAlignment: '中立阵营',
      }),
    ).toBe('@#p1现在是中立阵营的@酒鬼')
  })

  it('formats cognitive-override role changes for both role-only and role-and-alignment', () => {
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-only',
        roleName: '@图书管理员',
        overrideRoleName: '@酒鬼',
      }),
    ).toBe('@#p1现在是@酒鬼（以为自己是@图书管理员）')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-and-alignment',
        roleName: '@图书管理员',
        overrideRoleName: '@酒鬼',
        alignmentId: 'evil',
      }),
    ).toBe('@#p1现在是邪恶阵营的@酒鬼（以为自己是@图书管理员）')
  })

  it('falls back to ? when role or custom alignment is missing', () => {
    expect(
      composeRoleChangeSnippet({
        actorName: '小黑',
        optionId: 'role-only',
      }),
    ).toBe('小黑现在是?')
    expect(
      composeRoleChangeSnippet({
        actorName: '小黑',
        optionId: 'alignment-only',
        alignmentId: 'custom',
      }),
    ).toBe('小黑现在是?')
  })
})

describe('record draft helpers', () => {
  it('appends snippets cleanly with smart comma joining between clauses', () => {
    expect(appendRecordSnippet('', '@#p1死亡了')).toBe('@#p1死亡了')
    expect(appendRecordSnippet('  ', '@#p1死亡了')).toBe('@#p1死亡了')
    expect(appendRecordSnippet('@#p1提名了@#p2（2票）', '，未处决')).toBe(
      '@#p1提名了@#p2（2票），未处决',
    )
    expect(appendRecordSnippet('@#p1选择了@#p2', '@#p2中毒了')).toBe(
      '@#p1选择了@#p2，@#p2中毒了',
    )
  })

  it('formats final text with optional period without duplicating punctuation', () => {
    expect(formatRecordFinalText('  ', true)).toBe('')
    expect(formatRecordFinalText('A提名了A（2票）', true)).toBe(
      'A提名了A（2票）。',
    )
    expect(formatRecordFinalText('A提名了A（2票）', false)).toBe(
      'A提名了A（2票）',
    )
    expect(formatRecordFinalText('A提名了A（2票）。', true)).toBe(
      'A提名了A（2票）。',
    )
    expect(formatRecordFinalText('A提名了谁？', true)).toBe('A提名了谁？')
  })

  it('deduplicates record icons while preserving order', () => {
    expect(mergeRecordIcons([], 'nominate-execute')).toEqual([
      'nominate-execute',
    ])
    expect(mergeRecordIcons(['nominate-execute'], 'nominate-execute')).toEqual([
      'nominate-execute',
    ])
    expect(mergeRecordIcons(['nominate-execute'], 'death-revive')).toEqual([
      'nominate-execute',
      'death-revive',
    ])
    expect(mergeRecordIcons(['nominate-execute'], undefined)).toEqual([
      'nominate-execute',
    ])
  })
})

describe('composeClaimRoleSnippet and composeGainAbilitySnippet', () => {
  it('composes role claims with script role or custom text', () => {
    expect(
      composeClaimRoleSnippet({
        actorName: '@#p1',
        roleName: '@洗衣妇',
      }),
    ).toBe('@#p1声称自己是@洗衣妇')
    expect(
      composeClaimRoleSnippet({
        actorName: '@#p1',
        customClaim: '外来者',
      }),
    ).toBe('@#p1【声称】外来者')
    expect(
      composeClaimRoleSnippet({
        actorName: '@#p1',
        customClaim: '自己是外来者',
      }),
    ).toBe('@#p1【声称】自己是外来者')
    expect(
      composeClaimRoleSnippet({
        actorName: '@#p1',
        customClaim: '【声称】双身份（@洗衣妇/#小果）',
      }),
    ).toBe('@#p1【声称】双身份（@洗衣妇/#小果）')
    expect(
      composeClaimRoleSnippet({
        actorName: '@#p1',
        actionPrefix: '【声称】',
        customClaim: '外来者',
      }),
    ).toBe('@#p1【声称】外来者')
    expect(
      composeClaimRoleSnippet(
        {
          actorName: '@#p1',
          customClaim: 'Outsider',
        },
        'en',
      ),
    ).toBe('@#p1 [Claimed] Outsider')
    expect(
      composeClaimRoleSnippet(
        {
          actorName: '@#p1',
          customClaim: '[Claimed] Outsider',
        },
        'en',
      ),
    ).toBe('@#p1 [Claimed] Outsider')
    expect(
      composeClaimRoleSnippet({
        actorName: '@#p1',
      }),
    ).toBe('@#p1声称了自己的角色')
  })

  it('composes gained abilities with script role or custom text (auto-appending 的能力)', () => {
    expect(
      composeGainAbilitySnippet({
        actorName: '@#p1',
        roleName: '@共情者',
      }),
    ).toBe('@#p1获得了@共情者的能力')
    expect(
      composeGainAbilitySnippet({
        actorName: '@#p1',
        customAbility: '杀手',
      }),
    ).toBe('@#p1获得了杀手的能力')
    expect(
      composeGainAbilitySnippet({
        actorName: '@#p1',
        customAbility: '一次额外投票能力',
      }),
    ).toBe('@#p1获得了一次额外投票能力')
    expect(
      composeGainAbilitySnippet({
        actorName: '@#p1',
      }),
    ).toBe('@#p1获得了能力')
  })
})

describe('MADNESS_OPTIONS and composeMadnessSnippet', () => {
  it('exposes structured madness sub-options under 状态异常（中毒/醉酒/疯狂等）', () => {
    expect(
      STATUS_ANOMALY_OPTIONS.find((o) => o.id === 'mad')?.opensMadnessMenu,
    ).toBe(true)
    expect(MADNESS_OPTIONS.map((o) => o.id)).toEqual([
      'mad-simple',
      'mad-about-role',
      'mad-player-evil',
      'recover-mad',
      'mad-custom',
    ])
  })

  it('composes madness snippets across all options with 了 and colons', () => {
    expect(
      composeMadnessSnippet({
        actorName: '@#p1',
        optionId: 'mad-simple',
      }),
    ).toBe('@#p1疯狂了')
    expect(
      composeMadnessSnippet({
        actorName: '@#p1',
        optionId: 'mad-about-role',
        roleName: '@洗衣妇',
      }),
    ).toBe('@#p1疯狂了：自己是@洗衣妇')
    expect(
      composeMadnessSnippet({
        actorName: '@#p1',
        optionId: 'mad-player-evil',
        targetName: '@#p2',
      }),
    ).toBe('@#p1疯狂了：@#p2是邪恶的')
    expect(
      composeMadnessSnippet({
        actorName: '@#p1',
        optionId: 'recover-mad',
      }),
    ).toBe('@#p1恢复正常了（不再疯狂）')
    expect(
      composeMadnessSnippet({
        actorName: '@#p1',
        optionId: 'mad-custom',
        customText: '自己是外来者',
      }),
    ).toBe('@#p1疯狂了：自己是外来者')
  })
})

describe('CHOOSE_OPTIONS and composeChooseSnippet', () => {
  it('registers 选择 as a top-level player record action', () => {
    expect(PLAYER_RECORD_ACTIONS.find((a) => a.id === 'choose')?.label).toBe(
      '选择',
    )
    expect(CHOOSE_OPTIONS.map((o) => o.id)).toEqual([
      'choose-players',
      'choose-role',
      'choose-player-and-role',
      'choose-no-one',
      'choose-custom',
    ])
  })

  it('composes choose snippets for players, roles, combined, none, and custom', () => {
    expect(
      composeChooseSnippet({
        actorName: '@#p1',
        optionId: 'choose-players',
        targetNames: ['@#p2', '@#p3'],
      }),
    ).toBe('@#p1选择了@#p2、@#p3')
    expect(
      composeChooseSnippet({
        actorName: '@#p1',
        optionId: 'choose-players',
        targetNames: ['@#p2'],
        note: '施加保护',
      }),
    ).toBe('@#p1选择了@#p2，施加保护')
    expect(
      composeChooseSnippet({
        actorName: '@#p1',
        optionId: 'choose-role',
        roleName: '@占卜师',
      }),
    ).toBe('@#p1选择了@占卜师')
    expect(
      composeChooseSnippet({
        actorName: '@#p1',
        optionId: 'choose-player-and-role',
        targetNames: ['@#p2'],
        roleName: '@小恶魔',
      }),
    ).toBe('@#p1选择了@#p2和@小恶魔')
    expect(
      composeChooseSnippet({
        actorName: '@#p1',
        optionId: 'choose-no-one',
      }),
    ).toBe('@#p1没有选择任何玩家')
    expect(
      composeChooseSnippet({
        actorName: '@#p1',
        optionId: 'choose-custom',
        customText: '在今夜不使用能力',
      }),
    ).toBe('@#p1选择了在今夜不使用能力')
  })
})

describe('LEARN_OPTIONS and composeLearnSnippet', () => {
  it('registers 得知 as a top-level player record action', () => {
    expect(PLAYER_RECORD_ACTIONS.find((a) => a.id === 'learn')?.label).toBe(
      '得知',
    )
    expect(LEARN_OPTIONS.map((o) => o.id)).toEqual([
      'learn-number',
      'learn-yes-no',
      'learn-player-is-role',
      'learn-two-players-role',
      'learn-players',
      'learn-roles',
      'learn-alignment',
      'learn-custom',
    ])
  })

  it('composes learn snippets with natural colons across all options', () => {
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-number',
        numberValue: 0,
      }),
    ).toBe('@#p1得知了一个数字：0')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-number',
        numberValue: 2,
      }),
    ).toBe('@#p1得知了一个数字：2')
    expect(LEARN_NUMBER_SUFFIX_PRESETS).toContain('名玩家因自身能力被唤醒')
    expect(LEARN_NUMBER_SUFFIX_PRESETS).toContain('名死亡邪恶玩家')
    expect(LEARN_NUMBER_SUFFIX_PRESETS).toContain('步（恶魔与爪牙距离）')
    expect(LEARN_NUMBER_SUFFIX_PRESETS).toContain('个猜测正确的角色')
    expect(LEARN_YES_NO_NOTE_PRESETS).toContain('其中有恶魔')
    expect(LEARN_PLAYERS_NOTE_PRESETS).toContain('非恶魔玩家')
    expect(LEARN_ROLES_NOTE_PRESETS).toContain('为恶魔伪装')
    expect(CHOOSE_NOTE_PRESETS).toContain('投票算作三票')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-number',
        numberValue: 2,
        numberSuffix: '名玩家因自身能力被唤醒',
      }),
    ).toBe('@#p1得知了：2名玩家因自身能力被唤醒')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-number',
        numberValue: 1,
        numberSuffix: '名邪恶玩家',
      }),
    ).toBe('@#p1得知了：1名邪恶玩家')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-yes-no',
        yesNo: 'yes',
      }),
    ).toBe('@#p1得知了：「是」')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-yes-no',
        yesNo: 'no',
        note: '查验无恶魔',
      }),
    ).toBe('@#p1得知了：「否」（查验无恶魔）')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-player-is-role',
        targetNames: ['@#p2'],
        roleNames: ['@小恶魔'],
      }),
    ).toBe('@#p1得知了：@#p2是@小恶魔')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-two-players-role',
        targetNames: ['@#p2', '@#p3'],
        roleNames: ['@图书管理员'],
      }),
    ).toBe('@#p1得知了：@#p2和@#p3之一是@图书管理员')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-players',
        targetNames: ['@#p2', '@#p3', '@#p4'],
        note: '其中含一名邪恶玩家',
      }),
    ).toBe('@#p1得知了：@#p2、@#p3、@#p4（其中含一名邪恶玩家）')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-roles',
        roleNames: ['@洗衣妇', '@投毒者'],
      }),
    ).toBe('@#p1得知了：@洗衣妇、@投毒者')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-alignment',
        targetNames: ['@#p2'],
        alignment: 'evil',
      }),
    ).toBe('@#p1得知了：@#p2是邪恶阵营')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-custom',
        customText: '恶魔不在场',
      }),
    ).toBe('@#p1得知了：恶魔不在场')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-custom',
        customText: '：恶魔不在场',
      }),
    ).toBe('@#p1得知了：恶魔不在场')
  })
})

describe('formatRecordFinalText with inline color markup', () => {
  it('avoids appending a duplicate period when sentence punctuation sits inside color markup', () => {
    expect(formatRecordFinalText('他说[#9E2A2B|这是真话。]', true)).toBe(
      '他说[#9E2A2B|这是真话。]',
    )
    expect(formatRecordFinalText('他说[#9E2A2B|这是真话]', true)).toBe(
      '他说[#9E2A2B|这是真话]。',
    )
  })
})

describe('cause attribution and action prefixes across snippet composers', () => {
  it('formats causePlayerName across status, madness, death/execution, role-change, and gain-ability', () => {
    expect(
      composeStatusAnomalySnippet({
        actorName: '@#p1',
        optionId: 'drunk',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而醉酒了')
    expect(
      composeStatusAnomalySnippet({
        actorName: '@#p1',
        optionId: 'recover-poison',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而恢复健康了（不再中毒）')
    expect(
      composeMadnessSnippet({
        actorName: '@#p1',
        optionId: 'mad-about-role',
        roleName: '@洗衣妇',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力而疯狂了：自己是@洗衣妇')
    expect(
      composeDeathReviveSnippet({
        actorName: '@#p1',
        optionId: 'died-by-execution',
        causePlayerName: '@#p3',
      }),
    ).toBe('@#p1因@#p3的能力而死于处决了')
    expect(
      composeNominateExecuteSnippet({
        actorName: '@#p1',
        optionId: 'executed-simple',
        causePlayerName: '@#p3',
      }),
    ).toBe('@#p1因@#p3的能力而被处决了')
    expect(
      composeRoleChangeSnippet({
        actorName: '@#p1',
        optionId: 'role-only',
        roleName: '@小恶魔',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力现在是@小恶魔')
    expect(
      composeGainAbilitySnippet({
        actorName: '@#p1',
        roleName: '@投毒者',
        causePlayerName: '@#p2',
      }),
    ).toBe('@#p1因@#p2的能力获得了@投毒者的能力')
  })

  it('prepends actionPrefix (一起 / 【声称】) cleanly and omits it when actorName is empty', () => {
    expect(
      composeChooseSnippet({
        actorName: '@#p1、@#p2、@#p3、@#p4',
        optionId: 'choose-players',
        targetNames: ['@#p5'],
        actionPrefix: '一起',
      }),
    ).toBe('@#p1、@#p2、@#p3、@#p4一起选择了@#p5')
    expect(
      composeLearnSnippet({
        actorName: '@#p1',
        optionId: 'learn-number',
        numberValue: 1,
        actionPrefix: '【声称】',
      }),
    ).toBe('@#p1【声称】得知了一个数字：1')
    expect(
      composeLearnSnippet({
        actorName: '',
        optionId: 'learn-yes-no',
        yesNo: 'yes',
        actionPrefix: '【声称】',
      }),
    ).toBe('得知了：「是」')
  })
})
