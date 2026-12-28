import { afterEach, describe, expect, it } from 'vitest'
import { setAppLocale } from '@/i18n'
import { composeCustomTextLog } from '@/lib/customTextCompose'
import {
  ANNOUNCE_WINNER_OPTIONS,
  composeAnnounceWinnerSnippet,
  composeGroupSubActionSnippet,
  formatGroupActorLabel,
  getGroupEntityOptions,
  getGroupSubActions,
  getStorytellerActionCategories,
  GLOBAL_RECORD_ACTIONS,
  GROUP_ENTITY_OPTIONS,
  GROUP_SUB_ACTIONS,
  groupEntitySelectValue,
  isFactionGroupId,
  isPlayerActorOrTargetId,
  parseGroupEntitySelectValue,
  resolveActorOrTargetMention,
  STORYTELLER_ACTION_CATEGORIES,
} from './groupRecordActions'

describe('GROUP_ENTITY_OPTIONS & select value helpers', () => {
  it('exposes all 8 requested group & storyteller entities in order', () => {
    expect(GROUP_ENTITY_OPTIONS.map((g) => g.label)).toEqual([
      '全体玩家',
      '镇民们',
      '爪牙们',
      '外来者们',
      '恶魔们',
      '善良玩家',
      '邪恶玩家',
      '说书人',
    ])
  })

  it('encodes, parses, and resolves group vs player values for custom text', () => {
    const minionsVal = groupEntitySelectValue('minions')
    expect(parseGroupEntitySelectValue(minionsVal)).toBe('minions')
    expect(resolveActorOrTargetMention(minionsVal)).toBe('爪牙们')
    expect(isPlayerActorOrTargetId(minionsVal)).toBe(false)

    expect(parseGroupEntitySelectValue('p1')).toBeNull()
    expect(resolveActorOrTargetMention('p1')).toBe('@#p1')
    expect(isPlayerActorOrTargetId('p1')).toBe(true)

    expect(resolveActorOrTargetMention('')).toBe('')
    expect(isPlayerActorOrTargetId('')).toBe(false)
  })

  it('composes custom text cleanly with group actors and group targets', () => {
    expect(
      composeCustomTextLog({
        actorName: resolveActorOrTargetMention(groupEntitySelectValue('minions')),
        actionId: 'learn',
        targetNames: [
          resolveActorOrTargetMention(groupEntitySelectValue('demons')),
        ],
        text: '是@小恶魔',
      }),
    ).toBe('爪牙们得知了：恶魔们是@小恶魔')

    expect(
      composeCustomTextLog({
        actorName: resolveActorOrTargetMention('p1'),
        actionId: 'visit-storyteller',
        targetNames: [],
        text: '询问规则',
      }),
    ).toBe('@#p1拜访了说书人，询问规则')
  })
})

describe('GROUP_SUB_ACTIONS & composeGroupSubActionSnippet', () => {
  it('configures 爪牙们 with 小怪宝, 一起得知(某个角色在场/自定义), and 自定义', () => {
    const minionActions = GROUP_SUB_ACTIONS.minions
    expect(minionActions.map((a) => a.label)).toEqual([
      '一起决定由谁照顾小怪宝',
      '一起得知',
      '自定义',
    ])
    const learnTogether = minionActions.find(
      (a) => a.id === 'minions-learn-together',
    )
    expect(learnTogether?.kind).toBe('sub-menu')
    expect(learnTogether?.children?.map((c) => c.label)).toEqual([
      '某个角色在场',
      '自定义',
    ])
    expect(learnTogether?.children?.[1]?.defaultActionId).toBe('learn')
  })

  it('configures 全体玩家 with 得知某名玩家是某个角色 and 自定义', () => {
    expect(GROUP_SUB_ACTIONS['all-players'].map((a) => a.label)).toEqual([
      '得知某名玩家是某个角色',
      '自定义',
    ])
  })

  it('composes 爪牙们 sub-action snippets', () => {
    expect(
      composeGroupSubActionSnippet({
        groupId: 'minions',
        actionId: 'minions-babysit',
        playerToken: '@#p1',
      }),
    ).toBe('爪牙们一起决定了由@#p1照顾小怪宝')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'minions',
        actionId: 'minions-learn-role-in-play',
        roleMention: '@洗衣妇',
      }),
    ).toBe('爪牙们一起得知了：@洗衣妇在场')
  })

  it('composes 全体玩家 and other group sub-action snippets', () => {
    expect(
      composeGroupSubActionSnippet({
        groupId: 'all-players',
        actionId: 'all-player-is-role',
        playerToken: '@#p2',
        roleMention: '@共情者',
      }),
    ).toBe('全体玩家得知了：@#p2是@共情者')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'demons',
        actionId: 'demons-three-bluffs',
        roleMentions: ['@洗衣妇', '@共情者', '@僧侣'],
      }),
    ).toBe('恶魔们得知了3个不在场角色：@洗衣妇、@共情者、@僧侣')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'demons',
        actionId: 'demons-which-minions',
        minionTokens: ['@#p1', '@#p4'],
      }),
    ).toBe('恶魔们得知了爪牙是：@#p1、@#p4')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'evil-players',
        actionId: 'evil-recognize',
      }),
    ).toBe('邪恶玩家互相确认了身份')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-player-is-role',
        playerToken: '@#p3',
        roleMention: '@投毒者',
      }),
    ).toBe('说书人告知了玩家：@#p3是@投毒者')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-make-mad',
        playerToken: '@#p3',
      }),
    ).toBe('说书人使@#p3疯狂了')
  })

  it('organizes Storyteller categories, new ruling/role actions, and optional inform recipientToken', () => {
    expect(STORYTELLER_ACTION_CATEGORIES.map((c) => c.id)).toEqual([
      'inform',
      'ruling',
      'setup-roles',
      'custom',
    ])
    for (const action of GROUP_SUB_ACTIONS.storyteller) {
      expect(action.category).toBeDefined()
    }

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-three-out',
        recipientToken: '恶魔们（@#p4）',
        roleMentions: ['@洗衣妇', '@厨师', '@僧侣'],
      }),
    ).toBe('说书人告知了恶魔们（@#p4）3个不在场角色：@洗衣妇、@厨师、@僧侣')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-player-is-role',
        recipientToken: '@#p1',
        playerToken: '@#p2',
        roleMention: '@投毒者',
      }),
    ).toBe('说书人告知了@#p1：@#p2是@投毒者')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-execute-player',
        playerToken: '@#p2',
      }),
    ).toBe('说书人处决了@#p2')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-kill-player',
        playerToken: '@#p2',
      }),
    ).toBe('说书人使@#p2死亡了')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-revive-player',
        playerToken: '@#p2',
      }),
    ).toBe('说书人使@#p2复活了')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-make-poisoned',
        playerToken: '@#p2',
      }),
    ).toBe('说书人使@#p2中毒了')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-make-drunk',
        playerToken: '@#p2',
      }),
    ).toBe('说书人使@#p2醉酒了')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-clear-status',
        playerToken: '@#p2',
      }),
    ).toBe('说书人解除了@#p2的异常状态')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-removed-role',
        roleMention: '@圣洁之魂',
      }),
    ).toBe('说书人移除了@圣洁之魂')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-exile-player',
        playerToken: '@#p3',
      }),
    ).toBe('说书人流放了@#p3')
  })

  it('lists included member players for 镇民们, 爪牙们, 外来者们, and 恶魔们', () => {
    expect(isFactionGroupId('townsfolk')).toBe(true)
    expect(isFactionGroupId('minions')).toBe(true)
    expect(isFactionGroupId('outsiders')).toBe(true)
    expect(isFactionGroupId('demons')).toBe(true)
    expect(isFactionGroupId('all-players')).toBe(false)
    expect(isFactionGroupId('storyteller')).toBe(false)

    expect(formatGroupActorLabel('minions', ['@#p1', '@#p2'])).toBe(
      '爪牙们（@#p1、@#p2）',
    )
    expect(formatGroupActorLabel('minions', [])).toBe('爪牙们')
    expect(formatGroupActorLabel('all-players', ['@#p1'])).toBe('全体玩家')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'minions',
        actionId: 'minions-babysit',
        playerToken: '@#p1',
        actorMemberTokens: ['@#p1', '@#p3'],
      }),
    ).toBe('爪牙们（@#p1、@#p3）一起决定了由@#p1照顾小怪宝')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'townsfolk',
        actionId: 'townsfolk-role-in-play',
        roleMention: '@酒鬼',
        actorMemberTokens: ['@#p2'],
      }),
    ).toBe('镇民们（@#p2）得知了：@酒鬼在场')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'outsiders',
        actionId: 'outsiders-role-in-play',
        roleMention: '@投毒者',
        actorMemberTokens: ['@#p4'],
      }),
    ).toBe('外来者们（@#p4）得知了：@投毒者在场')

    expect(
      composeGroupSubActionSnippet({
        groupId: 'demons',
        actionId: 'demons-three-bluffs',
        roleMentions: ['@洗衣妇', '@共情者'],
        actorMemberTokens: ['@#p5'],
      }),
    ).toBe('恶魔们（@#p5）得知了3个不在场角色：@洗衣妇、@共情者')
  })
})

describe('GLOBAL_RECORD_ACTIONS & composeAnnounceWinnerSnippet', () => {
  it('includes 宣布胜负 and extensible global actions', () => {
    expect(GLOBAL_RECORD_ACTIONS.map((a) => a.id)).toContain('announce-winner')
    expect(ANNOUNCE_WINNER_OPTIONS.map((o) => o.label)).toEqual([
      '善良阵营获胜',
      '邪恶阵营获胜',
      '自定义阵营获胜',
      '平局 / 游戏终止',
    ])
  })

  it('composes winner announcements including auto-suffixed custom alignment', () => {
    expect(composeAnnounceWinnerSnippet({ optionId: 'good-wins' })).toBe(
      '游戏结束，善良阵营获胜',
    )
    expect(composeAnnounceWinnerSnippet({ optionId: 'evil-wins' })).toBe(
      '游戏结束，邪恶阵营获胜',
    )
    expect(
      composeAnnounceWinnerSnippet({
        optionId: 'custom-wins',
        customAlignment: '中立',
      }),
    ).toBe('游戏结束，中立阵营获胜')
    expect(
      composeAnnounceWinnerSnippet({
        optionId: 'custom-wins',
        customAlignment: '中立阵营',
      }),
    ).toBe('游戏结束，中立阵营获胜')
    expect(composeAnnounceWinnerSnippet({ optionId: 'draw' })).toBe(
      '游戏结束，本局平局',
    )
  })
})

describe('groupRecordActions English support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('provides localized English options and composes English group snippets', () => {
    setAppLocale('en', { persist: false })
    expect(getGroupEntityOptions('en').map((g) => g.label)).toContain(
      'Storyteller',
    )
    expect(getStorytellerActionCategories('en').length).toBeGreaterThan(0)

    const demonAction = getGroupSubActions('demons', 'en').find(
      (a) => a.id === 'demons-three-bluffs',
    )!
    expect(
      composeGroupSubActionSnippet(
        {
          groupId: 'demons',
          actionId: demonAction.id,
          roleMentions: ['@Washerwoman', '@Empath'],
          actorMemberTokens: ['@#p5'],
        },
        'en',
      ),
    ).toBe('Demons (@#p5) learned 3 Demon bluffs: @Washerwoman, @Empath')

    expect(
      composeAnnounceWinnerSnippet({ optionId: 'good-wins' }, 'en'),
    ).toBe('Game over, Good wins')
    expect(
      composeAnnounceWinnerSnippet(
        { optionId: 'custom-wins', customAlignment: 'Neutral' },
        'en',
      ),
    ).toBe('Game over, Neutral wins')

    const stUseAbilityEn = getGroupSubActions('storyteller', 'en').find(
      (a) => a.id === 'st-use-role-ability',
    )!
    expect(stUseAbilityEn.label).toBe('Use a role’s ability')
    expect(
      composeGroupSubActionSnippet(
        {
          groupId: 'storyteller',
          actionId: stUseAbilityEn.id,
          roleMention: '@Fortune Teller',
        },
        'en',
      ),
    ).toBe('Storyteller used @Fortune Teller’s ability')
  })

  it('includes st-use-role-ability under storyteller setup-roles and composes Chinese snippet', () => {
    const action = GROUP_SUB_ACTIONS.storyteller.find(
      (a) => a.id === 'st-use-role-ability',
    )
    expect(action).toBeDefined()
    expect(action?.category).toBe('setup-roles')
    expect(action?.kind).toBe('pick-role')
    expect(
      composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-use-role-ability',
        roleMention: '@占卜师',
      }),
    ).toBe('说书人使用了@占卜师的能力')
  })
})
