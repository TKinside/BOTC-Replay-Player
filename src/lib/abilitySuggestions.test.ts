import { afterEach, describe, expect, it } from 'vitest'
import type { Match, RoleDef } from '@/domain'
import { setAppLocale } from '@/i18n'
import { TROUBLE_BREWING_ROLES } from '@/adapters/script/officialRoles/troubleBrewing'
import {
  buildCustomEffectSnippet,
  evaluateAbilityCondition,
  findRecentExecutedPlayerId,
  hasPlayerUsedOnceAbility,
  inferAbilitySuggestionReport,
  inferAbilitySuggestions,
  inferNumberSuffix,
  inferPlayerAbilitySuggestionReport,
  inferRoleQuickNotes,
} from './abilitySuggestions'
import { parseVictoryOutcomeFromText } from '@/domain/matchOutcome'
import { CURATED_ROLE_SPECS, lookupCuratedRoleSpec } from './curatedRoleSuggestions'
import {
  collectCustomQuickActionPipelineStatusEffects,
  isCustomQuickActionStatic,
  renderCustomQuickActionPipeline,
} from './customRoleQuickActions'
import { deriveLivePlayerStatuses } from './playerStatusSync'
import { derivePlayerTimeline } from './playerTimeline'
import { lookupWikiRole, WIKI_ROLE_INDEX } from './wikiRoleIndex'

function getWikiRoleDef(id: string): RoleDef & { ability: string } {
  const wiki = WIKI_ROLE_INDEX.roles.find((r) => r.id === id)
  if (!wiki) throw new Error(`Missing wiki role: ${id}`)
  return {
    id: wiki.id,
    name: wiki.name,
    faction: wiki.faction,
    ability: wiki.ability,
    source: 'official',
  }
}

function getTbRole(name: string): RoleDef {
  const found = TROUBLE_BREWING_ROLES.find((r) => r.name === name)
  if (!found) throw new Error(`Missing TB role: ${name}`)
  return found
}

function makeCustomRole(
  id: string,
  name: string,
  ability: string,
  useRaw = false,
): RoleDef {
  return useRaw
    ? { id, name, faction: 'townsfolk', source: 'script-json', raw: { ability } }
    : { id, name, faction: 'townsfolk', source: 'script-json', ability }
}

describe('WIKI_ROLE_INDEX — official Clocktower Wiki database', () => {
  it('bundles 200+ official/Huadeng/Shanyu roles with 31 wiki ability categories', () => {
    expect(WIKI_ROLE_INDEX.roleCount).toBeGreaterThanOrEqual(200)
    expect(WIKI_ROLE_INDEX.categories.length).toBeGreaterThanOrEqual(30)
  })

  it('resolves roles by canonical Chinese name, alias, or English ID', () => {
    expect(lookupWikiRole({ id: 'assassin', name: '刺客' })?.categories).toContain(
      '额外死亡',
    )
    expect(lookupWikiRole({ id: 'assassin', name: '刺客' })?.categories).not.toContain(
      '保护',
    )
    expect(lookupWikiRole({ id: 'undertaker', name: '殡仪员' })?.name).toBe(
      '送葬者',
    )
    expect(lookupWikiRole({ id: 'slayer', name: '杀手' })?.name).toBe('猎手')
    expect(lookupWikiRole({ id: 'pit_hag', name: 'Pit-Hag' })?.name).toBe(
      '麻脸巫婆',
    )
  })

  it('disambiguates Ogre (食人魔) from Cannibal (食人族) and prevents alias collisions across dataset', () => {
    const customOgre = lookupWikiRole({ id: 'custom_ogre_1', name: '食人魔' })
    expect(customOgre?.id).toBe('ogre')
    expect(customOgre?.faction).toBe('outsider')

    const customCannibal = lookupWikiRole({ id: 'custom_cannibal_1', name: '食人族' })
    expect(customCannibal?.id).toBe('cannibal')
    expect(customCannibal?.faction).toBe('townsfolk')

    // Legacy ID-first compatibility remains intact
    expect(lookupWikiRole({ id: 'cannibal', name: '食人魔' })?.id).toBe('cannibal')

    const norm = (s: string) =>
      s.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
    const canonicalNames = new Map<string, string>()
    for (const entry of WIKI_ROLE_INDEX.roles) {
      canonicalNames.set(norm(entry.name), entry.id)
    }
    for (const entry of WIKI_ROLE_INDEX.roles) {
      for (const alias of entry.aliases ?? []) {
        const owner = canonicalNames.get(norm(alias))
        expect(owner, `alias "${alias}" on ${entry.id} collides with ${owner}`).toBeUndefined()
      }
    }
  })

  it('recommends Ogre actions and Ogre-only jinxes for custom-ID 食人魔 without confusing it with 食人族', () => {
    const ogreRole: RoleDef = {
      id: 'shirenmo',
      name: '食人魔',
      faction: 'outsider',
      source: 'script-json',
      ability:
        '在你的首个夜晚，你要选择除你以外的一名玩家：你转变为他的阵营，即使你已醉酒或中毒，但你不知道你转变后的阵营。',
    }
    const cannibalRole: RoleDef = {
      id: 'shirenzu',
      name: '食人族',
      faction: 'townsfolk',
      source: 'script-json',
      ability:
        '你拥有上个死于处决的玩家的能力。如果该玩家属于邪恶阵营，你中毒直到下个善良玩家死于处决。',
    }
    const scriptRoles: RoleDef[] = [
      ogreRole,
      cannibalRole,
      { id: 'recluse', name: '陌客', faction: 'outsider', source: 'official' },
      { id: 'spy', name: '间谍', faction: 'minion', source: 'official' },
      { id: 'butler', name: '管家', faction: 'outsider', source: 'official' },
      { id: 'juggler', name: '杂耍艺人', faction: 'townsfolk', source: 'official' },
    ]

    const ogreReport = inferAbilitySuggestionReport(ogreRole, {
      phaseKind: 'night',
      phaseIndex: 1,
      scriptRoles,
    })
    expect(ogreReport.primarySuggestions.map((s) => s.id)).toEqual([
      'curated-ogre-choose',
    ])
    const ogrePartnerIds = (ogreReport.jinxes ?? []).map((j) =>
      j.roleAId === 'ogre' ? j.roleBId : j.roleAId,
    )
    expect(ogrePartnerIds.sort()).toEqual(['recluse', 'spy'])

    const cannibalReport = inferAbilitySuggestionReport(cannibalRole, {
      phaseKind: 'day',
      phaseIndex: 1,
      scriptRoles,
    })
    expect(cannibalReport.primarySuggestions.map((s) => s.id)).toEqual([
      'gain-ability',
      'curated-cannibal-poisoned',
    ])
    const cannibalPartnerIds = (cannibalReport.jinxes ?? []).map((j) =>
      j.roleAId === 'cannibal' ? j.roleBId : j.roleAId,
    )
    expect(cannibalPartnerIds.sort()).toEqual(['butler', 'juggler'])
  })
})

describe('inferAbilitySuggestions — Trouble Brewing coverage', () => {
  it('洗衣妇 / 调查员 recommend learn-two-players-role', () => {
    for (const name of ['洗衣妇', '调查员']) {
      const list = inferAbilitySuggestions(getTbRole(name))
      expect(list.length).toBeGreaterThan(0)
      expect(list[0]?.action.kind).toBe('learn-two-players-role')
    }
  })

  it('图书管理员 recommends learn-two-players-role and instant no-outsiders snippet', () => {
    const list = inferAbilitySuggestions(getTbRole('图书管理员'))
    expect(list.map((s) => s.id)).toEqual([
      'learn-two-players-role',
      'instant-no-outsiders',
    ])
    const instant = list[1]!
    expect(instant.action.kind).toBe('instant-snippet')
    if (instant.action.kind === 'instant-snippet') {
      expect(instant.action.buildSnippet('@#p1')).toBe(
        '@#p1得知了：场上没有外来者',
      )
    }
  })

  it('厨师 / 共情者 recommend learn-number with suggestedSuffix', () => {
    const chef = inferAbilitySuggestions(getTbRole('厨师'))
    expect(chef[0]?.action).toEqual({
      kind: 'learn-number',
      suggestedSuffix: '对相邻邪恶玩家',
    })

    const empath = inferAbilitySuggestions(getTbRole('共情者'))
    expect(empath[0]?.action).toEqual({
      kind: 'learn-number',
      suggestedSuffix: '名邪恶玩家',
    })
  })

  it('占卜师 recommends choose 2 players -> learn-yes-no and setup 标记干扰项', () => {
    const list = inferAbilitySuggestions(getTbRole('占卜师'))
    expect(list.map((s) => s.id)).toEqual([
      'choose-then-yes-no',
      'curated-ft-red-herring',
    ])
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 2,
      followUp: { kind: 'learn-yes-no' },
    })
    expect(list[1]?.label).toBe('标记干扰项')
    expect(list[1]?.action.kind).toBe('custom-quick-action')
    if (list[1]?.action.kind === 'custom-quick-action') {
      expect(
        renderCustomQuickActionPipeline(list[1].action, {
          actorToken: '@#p1',
          values: { target: 'p2' },
          roles: [],
          locale: 'zh-CN',
        }),
      ).toBe('@#p2是@#p1的「干扰项」')
    }
    const enList = inferAbilitySuggestions(getTbRole('占卜师'), { locale: 'en' })
    expect(enList[1]?.action.kind).toBe('custom-quick-action')
    if (enList[1]?.action.kind === 'custom-quick-action') {
      expect(
        renderCustomQuickActionPipeline(enList[1].action, {
          actorToken: '@#p1',
          values: { target: 'p2' },
          roles: [],
          locale: 'en',
        }),
      ).toBe("@#p2 is @#p1's Red Herring")
    }
  })

  it('送葬者 recommends learn-player-is-role and auto-links recent executed player', () => {
    const noCtx = inferAbilitySuggestions(getTbRole('送葬者'))
    expect(noCtx[0]?.action).toEqual({
      kind: 'learn-player-is-role',
      prefillTargetPlayerId: undefined,
    })
    expect(noCtx[0]?.badge).toBe('直达')

    const withCtx = inferAbilitySuggestions(getTbRole('送葬者'), {
      recentExecutedPlayerId: 'p4',
      recentExecutedPlayerName: '老白',
    })
    expect(withCtx[0]?.action).toEqual({
      kind: 'learn-player-is-role',
      prefillTargetPlayerId: 'p4',
    })
    expect(withCtx[0]?.badge).toBe('自动关联')
    expect(withCtx[0]?.hint).toContain('老白')
  })

  it('僧侣 recommends choose 1 player with prefilled protect note', () => {
    const list = inferAbilitySuggestions(getTbRole('僧侣'))
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      defaultNote: '施加保护',
    })
  })

  it('守鸦人 recommends choose 1 player -> learn-role-of-chosen chain', () => {
    const list = inferAbilitySuggestions(getTbRole('守鸦人'))
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'learn-role-of-chosen' },
    })
  })

  it('猎手 recommends conditional target-died (恶魔), while 小恶魔 recommends unconditional target-died', () => {
    const slayer = inferAbilitySuggestions(getTbRole('猎手'))
    expect(slayer[0]?.badge).toBe('条件生效')
    expect(slayer[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: {
        kind: 'target-died',
        condition: {
          kind: 'target-faction',
          faction: 'demon',
          label: '所选玩家是恶魔',
        },
      },
    })

    const imp = inferAbilitySuggestions(getTbRole('小恶魔'))
    expect(imp[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'target-died' },
    })
  })

  it('管家 recommends choose 1 player with 作为主人 note', () => {
    const list = inferAbilitySuggestions(getTbRole('管家'))
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      defaultNote: '作为主人',
    })
  })

  it('投毒者 recommends choose 1 player with sync target-poisoned', () => {
    const list = inferAbilitySuggestions(getTbRole('投毒者'))
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'target-poisoned' },
    })
  })

  it('间谍 recommends instant 查看了魔典', () => {
    const list = inferAbilitySuggestions(getTbRole('间谍'))
    expect(list[0]?.id).toBe('instant-view-grimoire')
    if (list[0]?.action.kind === 'instant-snippet') {
      expect(list[0].action.buildSnippet('@#p3')).toBe('@#p3查看了魔典')
    }
  })

  it('红唇女郎 recommends curated become-demon branch action', () => {
    const list = inferAbilitySuggestions(getTbRole('红唇女郎'))
    expect(list[0]?.id).toBe('curated-sw-become-demon')
    expect(list[0]?.action.kind).toBe('custom-quick-action')
  })

  it('unindexed passive roles or undefined role return empty list', () => {
    expect(
      inferAbilitySuggestions(
        makeCustomRole('pure_passive', '纯被动', '你不会在夜晚死亡。'),
      ),
    ).toEqual([])
    expect(inferAbilitySuggestions(undefined)).toEqual([])
  })
})

describe('inferAbilitySuggestions — Wiki index precision (BMR / SnV / Experimental / Huadeng)', () => {
  it('刺客 (Assassin) recommends target-died, NEVER 施加保护 despite 即使…不会死亡', () => {
    const report = inferAbilitySuggestionReport({
      id: 'assassin',
      name: '刺客',
      ability:
        '每局游戏限一次，在夜晚时*，你可以选择一名玩家：他死亡，即使因为任何原因让他不会死亡。',
    })
    expect(report.source).toBe('wiki-index')
    expect(report.suggestions.map((s) => s.id)).toEqual(['choose-then-death'])
    expect(report.suggestions[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'target-died' },
    })
  })

  it('custom unindexed role with 即使…不会死亡 also recommends target-died, not protection', () => {
    const report = inferAbilitySuggestionReport(
      makeCustomRole(
        'custom_piercer',
        '破甲刺客',
        '每局游戏限一次，你可以选择一名玩家：他死亡，即使因为任何原因让他不会死亡。',
      ),
    )
    expect(report.source).toBe('keyword-fallback')
    expect(report.suggestions[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'target-died' },
    })
  })

  it('minimal script JSON role without ability text still resolves via wiki index', () => {
    const report = inferAbilitySuggestionReport({
      id: 'assassin',
      name: '刺客',
    })
    expect(report.source).toBe('wiki-index')
    expect(report.abilityText).toContain('选择一名玩家')
    expect(report.suggestions[0]?.id).toBe('choose-then-death')
  })

  it('教授 -> choose 1 player with conditional target-revived (镇民)', () => {
    const list = inferAbilitySuggestions({ id: 'professor', name: '教授' })
    expect(list[0]?.badge).toBe('条件生效')
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: {
        kind: 'target-revived',
        condition: {
          kind: 'target-faction',
          faction: 'townsfolk',
          label: '所选玩家是镇民',
        },
      },
    })
  })

  it('魔鬼代言人 -> choose 1 player (保护其免于被处决)', () => {
    const list = inferAbilitySuggestions({
      id: 'devilsadvocate',
      name: '魔鬼代言人',
    })
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      defaultNote: '保护其免于被处决',
    })
  })

  it('旅店老板 -> 2-step protect 2 players & drunk 1', () => {
    const list = inferAbilitySuggestions({ id: 'innkeeper', name: '旅店老板' })
    expect(list[0]?.id).toBe('curated-innkeeper-protect-drunk')
    expect(list[0]?.action.kind).toBe('custom-quick-action')
    if (list[0]?.action.kind === 'custom-quick-action') {
      expect(list[0].action.steps).toHaveLength(2)
      expect(list[0].action.steps?.[0]?.kind).toBe('template')
      expect(list[0].action.steps?.[1]?.kind).toBe('branch')
    }
  })

  it('痢蛭 -> emits BOTH target-died AND target-poisoned from its two sentences', () => {
    const list = inferAbilitySuggestions({ id: 'lleech', name: '痢蛭' })
    expect(list.map((s) => s.id)).toContain('choose-then-death')
    expect(list.map((s) => s.id)).toContain('choose-then-poison')
  })

  it('僵怖 / 沙巴洛斯 / 精神病患者 -> target-died (never confused with 免死 protection)', () => {
    for (const [id, name] of [
      ['zombuul', '僵怖'],
      ['shabaloth', '沙巴洛斯'],
      ['psychopath', '精神病患者'],
    ] as const) {
      const list = inferAbilitySuggestions({ id, name })
      expect(list[0]?.id).toBe('choose-then-death')
    }
  })

  it('博学者 -> curated 2-statement visit only (not once per game); 渔夫 -> curated advice only (once per game)', () => {
    const savantRep = inferAbilitySuggestionReport({ id: 'savant', name: '博学者' })
    expect(savantRep.mechanics?.oncePerGame).toBe(false)
    expect(savantRep.suggestions.map((s) => s.id)).toEqual(['curated-savant-visit-info'])

    const fishRep = inferAbilitySuggestionReport({ id: 'fisherman', name: '渔夫' })
    expect(fishRep.mechanics?.oncePerGame).toBe(true)
    expect(fishRep.suggestions.map((s) => s.id)).toEqual(['curated-fisherman-advice'])
  })

  it('侍女 -> choose 2 players then learn-number', () => {
    const list = inferAbilitySuggestions({ id: 'chambermaid', name: '侍女' })
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 2,
      followUp: { kind: 'learn-number', suggestedSuffix: '名玩家因自身能力被唤醒' },
    })
  })

  it('筑梦师 -> choose 1 player then learn-roles', () => {
    const list = inferAbilitySuggestions({ id: 'dreamer', name: '筑梦师' })
    expect(list[0]?.action.kind).toBe('choose-players')
    if (list[0]?.action.kind === 'choose-players') {
      expect(list[0].action.expectedCount).toBe(1)
      expect(list[0].action.followUp?.kind).toBe('learn-roles')
    }
  })

  it('麻脸巫婆 -> choose-player-and-role with conditional target-role-change (不在场)', () => {
    const list = inferAbilitySuggestions({ id: 'pithag', name: '麻脸巫婆' })
    expect(list[0]?.badge).toBe('条件生效')
    expect(list[0]?.action).toEqual({
      kind: 'choose-player-and-role',
      followUp: 'target-role-change',
      condition: { kind: 'role-not-in-play', label: '所选角色不在场' },
    })
  })

  it('洗脑师 -> choose-player-and-role with target-mad-about-role', () => {
    const list = inferAbilitySuggestions({ id: 'cerenovus', name: '洗脑师' })
    expect(list[0]?.action).toEqual({
      kind: 'choose-player-and-role',
      followUp: 'target-mad-about-role',
    })
  })

  it('哲学家 -> choose-role with gainAbilityAfter and conditional inPlayFollowUp holder-drunk', () => {
    const list = inferAbilitySuggestions({ id: 'philosopher', name: '哲学家' })
    expect(list[0]?.badge).toBe('条件生效')
    expect(list[0]?.action).toEqual({
      kind: 'choose-role',
      gainAbilityAfter: true,
      inPlayFollowUp: 'holder-drunk',
      condition: { kind: 'role-in-play', label: '所选角色在场' },
    })
  })

  it('水手 -> 2-step self/target drunk branch + survival passive', () => {
    const list = inferAbilitySuggestions({ id: 'sailor', name: '水手' })
    expect(list.map((s) => s.id)).toEqual([
      'curated-sailor-drink',
      'curated-sailor-no-death',
    ])
    expect(list[0]?.action.kind).toBe('custom-quick-action')
    if (list[0]?.action.kind === 'custom-quick-action') {
      const branchStep = list[0].action.steps?.[1]
      expect(branchStep?.kind).toBe('branch')
      if (branchStep?.kind === 'branch') {
        expect(branchStep.branches.map((b) => b.id)).toEqual([
          'actor-drunk',
          'target-drunk',
        ])
      }
    }
  })

  it('卖花女孩 / 女裁缝 -> yes-no flows', () => {
    expect(
      inferAbilitySuggestions({ id: 'flowergirl', name: '卖花女孩' })[0]?.action,
    ).toEqual({ kind: 'learn-yes-no' })
    expect(
      inferAbilitySuggestions({ id: 'seamstress', name: '女裁缝' })[0]?.action,
    ).toEqual({
      kind: 'choose-players',
      expectedCount: 2,
      followUp: { kind: 'learn-yes-no' },
    })
  })

  it('贵族 -> learn-players with count 3', () => {
    const list = inferAbilitySuggestions({ id: 'noble', name: '贵族' })
    expect(list[0]?.action).toEqual({
      kind: 'learn-players',
      expectedCount: 3,
    })
  })

  it('变异人 -> mad, and reads raw.ability fallback for custom JSON scripts', () => {
    const role = makeCustomRole(
      'custom_mutant',
      '自定义变异人',
      '如果你“疯狂”地证明自己是外来者，你可能被处决。',
      true,
    )
    const list = inferAbilitySuggestions(role)
    expect(list[0]?.action).toEqual({ kind: 'mad' })
  })
})

describe('Conditional abilities (如果 / 若) — inference & live evaluation', () => {
  const sampleRoles: RoleDef[] = [
    { id: 'exorcist', name: '驱魔人', faction: 'townsfolk', source: 'script-json' },
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'script-json' },
    { id: 'damsel', name: '落难少女', faction: 'outsider', source: 'script-json' },
    { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'script-json' },
    { id: 'imp', name: '小恶魔', faction: 'demon', source: 'script-json' },
    { id: 'fortuneteller', name: '占卜师', faction: 'townsfolk', source: 'script-json' },
  ]
  const samplePlayers = [
    { id: 'p1', name: '猪H', seatIndex: 0, roleId: 'exorcist', alignment: 'good' as const },
    { id: 'p2', name: '小明', seatIndex: 1, roleId: 'washerwoman', alignment: 'good' as const },
    { id: 'p3', name: '小红', seatIndex: 2, roleId: 'damsel', alignment: 'good' as const },
    { id: 'p4', name: '老黑', seatIndex: 3, roleId: 'poisoner', alignment: 'evil' as const },
    { id: 'p5', name: '阿徒', seatIndex: 4, roleId: 'imp', alignment: 'evil' as const },
    { id: 'p6', name: '未知', seatIndex: 5 },
  ]

  it('驱魔人 (Exorcist) detects demon-only conditional follow-up and evaluates live', () => {
    const list = inferAbilitySuggestions({ id: 'exorcist', name: '驱魔人' })
    expect(list[0]?.badge).toBe('条件生效')
    expect(list[0]?.action.kind).toBe('choose-players')
    if (
      list[0]?.action.kind === 'choose-players' &&
      list[0].action.followUp?.kind === 'custom-effect'
    ) {
      const { followUp } = list[0].action
      expect(followUp.condition).toEqual({
        kind: 'target-faction',
        faction: 'demon',
        label: '所选玩家是恶魔',
      })
      expect(
        buildCustomEffectSnippet(followUp, {
          actorToken: '@#p1',
          targetTokens: ['@#p5'],
        }),
      ).toBe('@#p5得知了被@#p1选中且当晚不会被唤醒')

      // Selecting Townsfolk -> unmet
      expect(
        evaluateAbilityCondition(followUp.condition!, {
          selectedPlayers: [samplePlayers[1]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')

      // Selecting Demon -> met
      expect(
        evaluateAbilityCondition(followUp.condition!, {
          selectedPlayers: [samplePlayers[4]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')

      // Selecting unassigned player -> unknown
      expect(
        evaluateAbilityCondition(followUp.condition!, {
          selectedPlayers: [samplePlayers[5]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unknown')
    } else {
      throw new Error('Expected custom-effect followUp for Exorcist')
    }
  })

  it('传教士 (Preacher) detects minion-only conditional follow-up', () => {
    const list = inferAbilitySuggestions({ id: 'preacher', name: '传教士' })
    expect(list[0]?.badge).toBe('条件生效')
    if (
      list[0]?.action.kind === 'choose-players' &&
      list[0].action.followUp?.kind === 'custom-effect'
    ) {
      expect(list[0].action.followUp.condition?.kind).toBe('target-faction')
      expect(
        evaluateAbilityCondition(list[0].action.followUp.condition!, {
          selectedPlayers: [samplePlayers[3]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')
      expect(
        evaluateAbilityCondition(list[0].action.followUp.condition!, {
          selectedPlayers: [samplePlayers[1]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')
    } else {
      throw new Error('Expected custom-effect followUp for Preacher')
    }
  })

  it('舞蛇人 (Snake Charmer) & 道士 (Daoshi) only trigger when selecting Demon and remain structuredClone-safe', () => {
    const sc = inferAbilitySuggestions({ id: 'snakecharmer', name: '舞蛇人' })
    expect(sc[0]?.badge).toBe('条件生效')
    expect(sc[0]?.id).toBe('choose-conditional-swap')
    if (
      sc[0]?.action.kind === 'choose-players' &&
      sc[0].action.followUp?.kind === 'custom-effect'
    ) {
      expect(sc[0].action.followUp.condition).toEqual({
        kind: 'target-faction',
        faction: 'demon',
        label: '所选玩家是恶魔',
      })
      const cloned = structuredClone(sc[0].action.followUp)
      expect(
        buildCustomEffectSnippet(cloned, {
          actorToken: '@#p1',
          targetTokens: ['@#p5'],
        }),
      ).toBe('@#p1与@#p5交换了角色和阵营，@#p5中毒了')
      expect(
        buildCustomEffectSnippet(cloned, {
          actorToken: '@#p1',
          targetTokens: ['@#p5'],
          locale: 'en',
        }),
      ).toBe('@#p1 and @#p5 swapped characters and alignments; @#p5 became poisoned')
    } else {
      throw new Error('Expected custom-effect followUp for Snake Charmer')
    }

    const daoshi = inferAbilitySuggestions({ id: 'daoshi', name: '道士' })
    expect(daoshi[0]?.badge).toBe('条件生效')
    expect(daoshi[0]?.id).toBe('choose-conditional-self-die-target-drunk')
    expect(() => structuredClone(daoshi[0]?.action)).not.toThrow()
  })

  it('every wiki role choose-players followUp is structuredClone-safe in zh-CN and en', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const entry of WIKI_ROLE_INDEX.roles) {
        const list = inferAbilitySuggestions(
          {
            id: entry.id,
            name: entry.name,
            ability: entry.ability,
          },
          { locale },
        )
        for (const s of list) {
          if (s.action.kind !== 'instant-snippet') {
            expect(() => structuredClone(s.action)).not.toThrow()
          }
        }
      }
    }
  })

  it('杂技演员 (Acrobat) recommends conditional actor-died, NEVER target-poisoned', () => {
    const list = inferAbilitySuggestions({ id: 'acrobat', name: '杂技演员' })
    expect(list[0]?.badge).toBe('条件生效')
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: {
        kind: 'actor-died',
        condition: { kind: 'manual', label: '当晚他醉酒、中毒或真实角色为酒鬼' },
      },
    })
  })

  it('女巫 (Witch) & 月之子 (Moonchild) recognize deferred conditions and do NOT immediately kill', () => {
    const witch = inferAbilitySuggestions({ id: 'witch', name: '女巫' })
    expect(witch[0]?.badge).toBe('条件延后')
    expect(witch[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      defaultNote: '施加诅咒',
    })

    const moonchild = inferAbilitySuggestions({ id: 'moonchild', name: '月之子' })
    expect(moonchild[0]?.badge).toBe('条件延后')
    expect(moonchild[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      defaultNote: '月之子死后公开选择',
    })
    expect(moonchild[1]?.id).toBe('curated-moonchild-night-kill')
  })

  it('半兽人 (Lycanthrope) evaluates good-alignment condition', () => {
    const list = inferAbilitySuggestions({ id: 'lycanthrope', name: '半兽人' })
    expect(list[0]?.badge).toBe('条件生效')
    if (list[0]?.action.kind === 'choose-players' && list[0].action.followUp?.condition) {
      expect(list[0].action.followUp.kind).toBe('target-died')
      expect(
        evaluateAbilityCondition(list[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[1]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')
      expect(
        evaluateAbilityCondition(list[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[3]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')
    } else {
      throw new Error('Expected conditional target-died for Lycanthrope')
    }
  })

  it('巡山人 (Huntsman) evaluates target-specific-role (落难少女)', () => {
    const list = inferAbilitySuggestions({ id: 'huntsman', name: '巡山人' })
    expect(list[0]?.badge).toBe('条件生效')
    if (list[0]?.action.kind === 'choose-players' && list[0].action.followUp?.condition) {
      expect(
        evaluateAbilityCondition(list[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[2]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')
      expect(
        evaluateAbilityCondition(list[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[1]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')
    } else {
      throw new Error('Expected specific-role condition for Huntsman')
    }
  })

  it('饕餮 (Taotie) evaluates distinct-factions & 掮客 (Qianke) evaluates same-alignment', () => {
    const taotie = inferAbilitySuggestions({ id: 'taotie', name: '饕餮' })
    if (taotie[0]?.action.kind === 'choose-players' && taotie[0].action.followUp?.condition) {
      // Townsfolk + Outsider + Minion -> all distinct -> met
      expect(
        evaluateAbilityCondition(taotie[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[1]!, samplePlayers[2]!, samplePlayers[3]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')
      // Two Townsfolk -> duplicate -> unmet
      expect(
        evaluateAbilityCondition(taotie[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[0]!, samplePlayers[1]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')
    } else {
      throw new Error('Expected conditional target-died for Taotie')
    }

    const qianke = inferAbilitySuggestions({ id: 'qianke', name: '掮客' })
    if (qianke[0]?.action.kind === 'choose-players' && qianke[0].action.followUp?.condition) {
      // Good + Good -> met
      expect(
        evaluateAbilityCondition(qianke[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[1]!, samplePlayers[2]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')
      // Good + Evil -> unmet
      expect(
        evaluateAbilityCondition(qianke[0].action.followUp.condition, {
          selectedPlayers: [samplePlayers[1]!, samplePlayers[3]!],
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')
    } else {
      throw new Error('Expected conditional followUp for Qianke')
    }
  })

  it('赌徒 (Gambler) evaluates guess-wrong against target actual role', () => {
    const gambler = inferAbilitySuggestions({ id: 'gambler', name: '赌徒' })
    expect(gambler[0]?.badge).toBe('条件生效')
    expect(gambler[0]?.action).toEqual({
      kind: 'choose-player-and-role',
      followUp: 'actor-died-on-wrong-guess',
      condition: { kind: 'guess-wrong', label: '猜测错误' },
    })
    if (gambler[0]?.action.kind === 'choose-player-and-role' && gambler[0].action.condition) {
      // Target is Washerwoman; guessing Fortune Teller -> met (wrong guess -> dies)
      expect(
        evaluateAbilityCondition(gambler[0].action.condition, {
          selectedPlayers: [samplePlayers[1]!],
          selectedRole: sampleRoles[5]!,
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('met')
      // Guessing Washerwoman -> unmet (right guess -> lives)
      expect(
        evaluateAbilityCondition(gambler[0].action.condition, {
          selectedPlayers: [samplePlayers[1]!],
          selectedRole: sampleRoles[1]!,
          allPlayers: samplePlayers,
          roles: sampleRoles,
        }).status,
      ).toBe('unmet')
    }
  })

  it('侍臣 (Courtier) / 鸩 (Zhen) / 麻脸巫婆 (Pit-Hag) evaluate role-in-play and role-not-in-play', () => {
    const courtier = inferAbilitySuggestions({ id: 'courtier', name: '侍臣' })
    expect(courtier[0]?.action).toEqual({
      kind: 'choose-role',
      gainAbilityAfter: false,
      inPlayFollowUp: 'holder-drunk',
      condition: { kind: 'role-in-play', label: '所选角色在场' },
    })
    if (courtier[0]?.action.kind === 'choose-role' && courtier[0].action.condition) {
      // Washerwoman IS in play (p2)
      const inPlayRes = evaluateAbilityCondition(courtier[0].action.condition, {
        selectedRole: sampleRoles[1]!,
        allPlayers: samplePlayers,
        roles: sampleRoles,
      })
      expect(inPlayRes.status).toBe('met')
      expect(inPlayRes.matchedPlayerIds).toEqual(['p2'])

      // Fortune Teller is NOT in play
      const outPlayRes = evaluateAbilityCondition(courtier[0].action.condition, {
        selectedRole: sampleRoles[5]!,
        allPlayers: samplePlayers,
        roles: sampleRoles,
      })
      expect(outPlayRes.status).toBe('unmet')
    }

    const zhen = inferAbilitySuggestions({ id: 'zhen', name: '鸩' })
    expect(zhen[0]?.action).toEqual({
      kind: 'choose-role',
      gainAbilityAfter: false,
      inPlayFollowUp: 'holder-poison-and-death',
      condition: { kind: 'role-in-play', label: '所选角色在场' },
    })

    // Pit-Hag role-not-in-play evaluation
    const pitCond = { kind: 'role-not-in-play' as const, label: '所选角色不在场' }
    expect(
      evaluateAbilityCondition(pitCond, {
        selectedRole: sampleRoles[5]!, // Fortune Teller not in play
        allPlayers: samplePlayers,
        roles: sampleRoles,
      }).status,
    ).toBe('met')
    expect(
      evaluateAbilityCondition(pitCond, {
        selectedRole: sampleRoles[1]!, // Washerwoman already in play
        allPlayers: samplePlayers,
        roles: sampleRoles,
      }).status,
    ).toBe('unmet')
  })

  it('流莺 (Harlot) attaches manual condition to learn-role-of-chosen so it does not auto-skip', () => {
    const harlot = inferAbilitySuggestions({ id: 'harlot', name: '流莺' })
    expect(harlot[0]?.badge).toBe('条件生效')
    expect(harlot[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: {
        kind: 'learn-role-of-chosen',
        condition: { kind: 'manual', label: '他同意' },
      },
    })
  })

  it('custom unindexed script role with 如果… parses condition cleanly', () => {
    const custom = makeCustomRole(
      'custom_inquisitor',
      '自定义审判官',
      '每个夜晚，你要选择一名玩家：如果他是爪牙，他中毒。',
    )
    const list = inferAbilitySuggestions(custom)
    expect(list[0]?.badge).toBe('条件生效')
    expect(list[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: {
        kind: 'target-poisoned',
        condition: {
          kind: 'target-faction',
          faction: 'minion',
          label: '所选玩家是爪牙',
        },
      },
    })
  })
})

describe('findRecentExecutedPlayerId', () => {
  const baseMatch: Match = {
    schemaVersion: 1,
    id: 'm1',
    title: '测试对局',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    perspective: 'storyteller-omniscient',
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: TROUBLE_BREWING_ROLES,
    },
    players: [
      { id: 'p1', name: '阿徒', seatIndex: 0, roleId: 'undertaker' },
      { id: 'p2', name: '小果', seatIndex: 1, roleId: 'washerwoman' },
      { id: 'p3', name: '夜枭', seatIndex: 2, roleId: 'imp' },
    ],
    phases: [
      { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
      { id: 'n2', kind: 'night', index: 2, label: '第 2 夜' },
    ],
    events: [
      {
        id: 'e1',
        phaseId: 'd1',
        typeId: 'custom',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
        text: '@#p2被处决，但不会死亡。',
      },
      {
        id: 'e2',
        phaseId: 'd1',
        typeId: 'custom',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
        text: '@#p3死于处决。',
      },
    ],
  }

  it('finds the most recent killed execution from the preceding day when in night phase', () => {
    expect(findRecentExecutedPlayerId(baseMatch, 'n2')).toBe('p3')
  })

  it('ignores non-lethal executions like 被处决，但不会死亡', () => {
    const matchOnlySurvive: Match = {
      ...baseMatch,
      events: [baseMatch.events[0]!],
    }
    expect(findRecentExecutedPlayerId(matchOnlySurvive, 'n2')).toBeUndefined()
  })
})

describe('inferPlayerAbilitySuggestionReport (gained role abilities)', () => {
  it('merges primary role and gained script role suggestions with sourceRoleName', () => {
    const imp = getTbRole('小恶魔')
    const poisoner = getTbRole('投毒者')
    const report = inferPlayerAbilitySuggestionReport(imp, [poisoner])

    expect(report.suggestions.some((s) => s.id === 'choose-then-death')).toBe(true)
    const poisonSuggestion = report.suggestions.find(
      (s) => s.sourceRoleName === '投毒者',
    )
    expect(poisonSuggestion).toBeDefined()
    expect(poisonSuggestion?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'target-poisoned' },
    })
    expect(report.gainedAbilitySummaries).toHaveLength(1)
    expect(report.gainedAbilitySummaries?.[0]?.roleName).toBe('投毒者')
  })

  it('still recommends gained role abilities when primary role is unassigned', () => {
    const empath = getTbRole('共情者')
    const report = inferPlayerAbilitySuggestionReport(undefined, [empath])
    expect(report.suggestions.length).toBeGreaterThan(0)
    expect(report.suggestions[0]?.sourceRoleName).toBe('共情者')
    expect(report.source).not.toBe('none')
  })
})

describe('context-aware Phase 1 suggestions (timing, death, once-per-game, impairment, jinxes)', () => {
  it('separates primary and secondary suggestions by night/day timing', () => {
    const washerwoman = getTbRole('洗衣妇')
    const n1 = inferAbilitySuggestionReport(washerwoman, {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    expect(n1.primarySuggestions.length).toBeGreaterThan(0)
    expect(n1.secondarySuggestions).toHaveLength(0)

    const n2 = inferAbilitySuggestionReport(washerwoman, {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(n2.primarySuggestions).toHaveLength(0)
    expect(n2.secondarySuggestions.length).toBeGreaterThan(0)
    expect(n2.secondarySuggestions[0]?.relevanceReason).toBe('首夜专属')

    const slayer = getTbRole('猎手')
    const slayerNight = inferAbilitySuggestionReport(slayer, {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(slayerNight.secondarySuggestions[0]?.relevanceReason).toBe('白天动作')
    const slayerDay = inferAbilitySuggestionReport(slayer, {
      phaseKind: 'day',
      phaseIndex: 1,
      alreadyUsedOnceAbility: false,
    })
    expect(slayerDay.primarySuggestions.length).toBeGreaterThan(0)
  })

  it('switches recommendations for dead players and on-death abilities like Ravenkeeper', () => {
    const empath = getTbRole('共情者')
    const deadEmpath = inferAbilitySuggestionReport(empath, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: true,
    })
    expect(deadEmpath.primarySuggestions).toHaveLength(0)
    expect(deadEmpath.secondarySuggestions[0]?.relevanceReason).toBe('玩家已死亡')

    const rk = getTbRole('守鸦人')
    const aliveRk = inferAbilitySuggestionReport(rk, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: false,
    })
    expect(aliveRk.primarySuggestions).toHaveLength(0)
    expect(aliveRk.secondarySuggestions[0]?.relevanceReason).toBe('死亡后触发')

    const deadRk = inferAbilitySuggestionReport(rk, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: true,
    })
    expect(deadRk.primarySuggestions.length).toBeGreaterThan(0)
    expect(deadRk.primarySuggestions[0]?.badge).toBe('死后触发')
  })

  it('detects once-per-game usage ignoring claims & excludeEventId, without poisoning gained roles', () => {
    const sampleMatch: Match = {
      schemaVersion: 1,
      id: 'm-once',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        origin: { kind: 'official-library', editionId: 'tb' },
        id: 'tb',
        name: '暗流涌动',
        roles: TROUBLE_BREWING_ROLES,
      },
      players: [
        { id: 'p1', name: '1号', seatIndex: 0, roleId: 'slayer' },
        { id: 'p2', name: '2号', seatIndex: 1, roleId: 'imp' },
      ],
      phases: [
        { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
        { id: 'd2', kind: 'day', index: 2, label: '第 2 天' },
      ],
      events: [
        {
          id: 'ev-claim',
          phaseId: 'd1',
          typeId: 'custom',
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
          text: '@#p2【声称】选择了@#p1。',
        },
        {
          id: 'ev-slay',
          phaseId: 'd1',
          typeId: 'custom',
          at: '2026-01-01T00:02:00.000Z',
          payload: {},
          text: '@#p1选择了@#p2（发动猎手能力）。',
        },
      ],
    }

    expect(hasPlayerUsedOnceAbility(sampleMatch, 'd2', 'p2')).toBe(false)
    expect(hasPlayerUsedOnceAbility(sampleMatch, 'd2', 'p1')).toBe(true)
    expect(hasPlayerUsedOnceAbility(sampleMatch, 'd2', 'p1', 'ev-slay')).toBe(false)

    const slayer = getTbRole('猎手')
    const poisoner = getTbRole('投毒者')
    const report = inferPlayerAbilitySuggestionReport(slayer, [poisoner], {
      phaseKind: 'night',
      phaseIndex: 2,
      alreadyUsedOnceAbility: true,
    })
    expect(report.secondarySuggestions.some((s) => s.relevanceReason === '限次已用')).toBe(true)
    const gainedPoisoner = report.primarySuggestions.find((s) => s.sourceRoleName === '投毒者')
    expect(gainedPoisoner).toBeDefined()
  })

  it('builds impairment summary, matches script jinxes, and infers timing for custom roles', () => {
    const poisonedReport = inferAbilitySuggestionReport(getTbRole('共情者'), {
      actorConditions: ['poisoned'],
      actorOverrideRoleName: '酒鬼',
      scriptRoles: [
        getTbRole('间谍'),
        { id: 'recluse', name: '陌客', faction: 'outsider', source: 'official' },
        getTbRole('共情者'),
        { id: 'damsel', name: '落难少女', faction: 'outsider', source: 'official' },
      ],
    })
    expect(poisonedReport.impairment?.isImpaired).toBe(true)
    expect(poisonedReport.impairment?.summary).toContain('中毒')
    expect(poisonedReport.impairment?.summary).toContain('酒鬼')

    const spyReport = inferAbilitySuggestionReport(getTbRole('间谍'), {
      scriptRoles: [
        getTbRole('间谍'),
        { id: 'damsel', name: '落难少女', faction: 'outsider', source: 'official' },
      ],
    })
    expect((spyReport.jinxes ?? []).some((j) => j.roleBName === '落难少女' || j.roleAName === '落难少女')).toBe(true)

    const customNight1 = inferAbilitySuggestionReport(
      makeCustomRole('custom_n1', '首夜测试者', '在你的首个夜晚，得知一个数字。'),
      { phaseKind: 'night', phaseIndex: 2 },
    )
    expect(customNight1.mechanics?.timing).toContain('first-night')
    expect(customNight1.secondarySuggestions[0]?.relevanceReason).toBe('首夜专属')
  })
})

describe('205-role Wiki wording precision (audit regression coverage)', () => {
  it('routes Washerwoman, Librarian, and Investigator to learn-two-players-role with faction-specific labels and instant none actions', () => {
    const lib = inferAbilitySuggestionReport(getWikiRoleDef('librarian'))
    expect(lib.suggestions[0]?.action.kind).toBe('learn-two-players-role')
    expect(lib.suggestions[0]?.label).toBe('得知两名玩家之一是某外来者')
    expect(lib.suggestions[1]?.id).toBe('instant-no-outsiders')

    const ww = inferAbilitySuggestionReport(getWikiRoleDef('washerwoman'))
    expect(ww.suggestions.map((s) => s.action.kind)).toEqual(['learn-two-players-role'])
    expect(ww.suggestions[0]?.label).toBe('得知两名玩家之一是某镇民')

    const inv = inferAbilitySuggestionReport(getWikiRoleDef('investigator'))
    expect(inv.suggestions[0]?.action.kind).toBe('learn-two-players-role')
    expect(inv.suggestions[0]?.label).toBe('得知两名玩家之一是某爪牙')
    expect(inv.suggestions[1]?.id).toBe('instant-no-minions')
  })

  it('prevents Empath from falsely emitting learn-players and emits exact direction/advantage snippets', () => {
    const emp = inferAbilitySuggestionReport(getWikiRoleDef('empath'))
    expect(emp.suggestions.map((s) => s.action.kind)).toEqual(['learn-number'])

    const shug = inferAbilitySuggestionReport(getWikiRoleDef('shugenja'))
    expect(shug.suggestions.map((s) => s.label)).toEqual([
      '得知：顺时针方向',
      '得知：逆时针方向',
    ])

    const qtj = inferAbilitySuggestionReport(getWikiRoleDef('qintianjian'))
    expect(qtj.suggestions.map((s) => s.label)).toEqual([
      '得知：左侧',
      '得知：右侧',
      '得知：两侧相同',
      '邻近有邪恶玩家：得知错误信息',
    ])

    const gen = inferAbilitySuggestionReport(getWikiRoleDef('general'))
    expect(gen.suggestions.map((s) => s.label)).toEqual([
      '得知：善良阵营占优',
      '得知：邪恶阵营占优',
      '得知：双方均势',
    ])
  })

  it('covers High Priestess, Choirboy, Tixingguan, Gudiao, Village Idiot, Pixie, King, Yinyangshi, and Summoner', () => {
    const hp = inferAbilitySuggestionReport(getWikiRoleDef('highpriestess'))
    expect(hp.suggestions[0]?.action.kind).toBe('learn-players')
    expect(hp.suggestions[0]?.label).toBe('得知 1 名推荐交流玩家')

    for (const id of ['tixingguan']) {
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(id), {
        recentExecutedPlayerId: 'p2',
        recentExecutedPlayerName: '2号玩家',
      })
      expect(rep.suggestions[0]?.id).toBe('learn-player-is-role')
      expect(rep.suggestions[0]?.action).toEqual({
        kind: 'learn-player-is-role',
      })
    }

    const cb = inferAbilitySuggestionReport(getWikiRoleDef('choirboy'))
    expect(cb.suggestions[0]?.action).toEqual({
      kind: 'learn-players',
      expectedCount: 1,
    })

    const gd = inferAbilitySuggestionReport(getWikiRoleDef('gudiao'))
    expect(gd.suggestions.map((s) => s.id)).toEqual([
      'curated-gudiao-poison',
      'curated-gudiao-reverse',
      'curated-gudiao-register',
    ])

    const vi = inferAbilitySuggestionReport(getWikiRoleDef('villageidiot'))
    expect(vi.suggestions).toHaveLength(2)
    expect(vi.suggestions[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 1,
      followUp: { kind: 'learn-alignment' },
    })
    expect(vi.suggestions[1]?.id).toBe('curated-vi-setup-drunk')

    const pixie = inferAbilitySuggestionReport(getWikiRoleDef('pixie'))
    expect(pixie.suggestions[0]?.action).toEqual({
      kind: 'learn-roles',
      defaultNote: '在场',
    })

    const king = inferAbilitySuggestionReport(getWikiRoleDef('king'))
    expect(king.suggestions[0]?.action).toEqual({
      kind: 'learn-roles',
      defaultNote: '在场存活',
    })

    const yys = inferAbilitySuggestionReport(getWikiRoleDef('yinyangshi'))
    expect(yys.suggestions[0]?.action).toEqual({
      kind: 'learn-roles',
      defaultNote: '其中有2个在场',
    })

    const sum = inferAbilitySuggestionReport(getWikiRoleDef('summoner'))
    expect(sum.suggestions.some((s) => s.action.kind === 'learn-roles')).toBe(true)
  })

  it('splits Night 1 vs Night 2+ timing per sentence for Godfather and Lleech', () => {
    const gfN1 = inferAbilitySuggestionReport(getWikiRoleDef('godfather'), {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    expect(gfN1.primarySuggestions.map((s) => s.action.kind)).toEqual([
      'learn-roles',
      'instant-snippet',
    ])
    expect(gfN1.secondarySuggestions[0]?.relevanceReason).toBe('次夜起生效')

    const gfN2 = inferAbilitySuggestionReport(getWikiRoleDef('godfather'), {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(gfN2.primarySuggestions[0]?.id).toBe('choose-then-death')
    expect(gfN2.secondarySuggestions[0]?.relevanceReason).toBe('首夜专属')

    const llN1 = inferAbilitySuggestionReport(getWikiRoleDef('lleech'), {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    expect(llN1.primarySuggestions.map((s) => s.id)).toEqual(['choose-then-poison'])
    expect(llN1.secondarySuggestions.map((s) => s.id)).toEqual([
      'choose-then-death',
      'curated-lleech-host-rule',
    ])

    const llN2 = inferAbilitySuggestionReport(getWikiRoleDef('lleech'), {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(llN2.primarySuggestions.map((s) => s.id)).toEqual(['choose-then-death'])
    expect(llN2.secondarySuggestions.map((s) => s.id)).toEqual([
      'choose-then-poison',
      'curated-lleech-host-rule',
    ])
  })

  it('suppresses false positives on passive/non-acting/other-player clauses', () => {
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('banxian')).suggestions.map((s) => s.id),
    ).toEqual(['curated-banxian-redirect'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('heshang')).suggestions.map((s) => s.id),
    ).toEqual(['curated-heshang-trigger'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('shijie')).suggestions.map((s) => s.id),
    ).toEqual(['curated-shijie-redirect'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('shusheng')).suggestions.map((s) => s.id),
    ).toEqual([
      'curated-shusheng-guess',
      'curated-shusheng-extra-kill',
      'curated-shusheng-n1',
    ])
    // Synthetic unindexed passive role guard for generic heuristics
    expect(
      inferAbilitySuggestionReport({
        id: 'synthpassiveguard',
        name: '守静者',
        ability: '任何在夜晚使用自身能力选择你的其他玩家，会改为选中另一名玩家。',
      }).suggestions,
    ).toEqual([])
    const goon = inferAbilitySuggestionReport(getWikiRoleDef('goon'))
    expect(goon.suggestions.map((s) => s.id)).toEqual(['curated-goon-first-target'])

    for (const id of ['ravenkeeper', 'barber', 'cacklejack', 'limao', 'wudaozhe']) {
      const kinds = inferAbilitySuggestionReport(getWikiRoleDef(id)).suggestions.map(
        (s) => s.action.kind,
      )
      expect(kinds).not.toContain('choose-role')
    }

    const fearmonger = inferAbilitySuggestionReport(getWikiRoleDef('fearmonger'))
    expect(fearmonger.suggestions.map((s) => s.id)).toEqual([
      'curated-fearmonger-choose',
      'curated-fearmonger-execute',
    ])

    const shabalothChoose = inferAbilitySuggestionReport(getWikiRoleDef('shabaloth')).suggestions.filter(
      (s) => s.action.kind === 'choose-players',
    )
    expect(shabalothChoose).toHaveLength(1)
  })

  it('infers exact number suffixes and quick notes across numeric, yes-no, learn, and choose roles', () => {
    expect(inferNumberSuffix(getWikiRoleDef('chef').ability)).toBe('对相邻邪恶玩家')
    expect(inferNumberSuffix(getWikiRoleDef('oracle').ability)).toBe('名死亡邪恶玩家')
    expect(inferNumberSuffix(getWikiRoleDef('clockmaker').ability)).toBe('步（恶魔与爪牙距离）')
    expect(inferNumberSuffix(getWikiRoleDef('chambermaid').ability)).toBe('名玩家因自身能力被唤醒')
    expect(inferNumberSuffix(getWikiRoleDef('juggler').ability)).toBe('个猜测正确的角色')
    expect(inferNumberSuffix(getWikiRoleDef('mathematician').ability)).toBe('名玩家能力运作异常')
    expect(inferNumberSuffix(getWikiRoleDef('empath').ability)).toBe('名邪恶玩家')

    expect(inferRoleQuickNotes(getWikiRoleDef('fortuneteller').ability).yesNoNote).toBe('其中有恶魔')
    expect(inferRoleQuickNotes(getWikiRoleDef('flowergirl').ability).yesNoNote).toBe('今天有恶魔投票')
    expect(inferRoleQuickNotes(getWikiRoleDef('towncrier').ability).yesNoNote).toBe('今天有爪牙提名')
    expect(inferRoleQuickNotes(getWikiRoleDef('seamstress').ability).yesNoNote).toBe('阵营相同')
    expect(inferRoleQuickNotes(getWikiRoleDef('knight').ability).learnPlayersNote).toBe('非恶魔玩家')
    expect(inferRoleQuickNotes(getWikiRoleDef('noble').ability).learnPlayersNote).toBe('其中有1名邪恶')
    expect(inferRoleQuickNotes(getWikiRoleDef('bountyhunter').ability).learnPlayersNote).toBe('邪恶玩家')
    expect(inferRoleQuickNotes(getWikiRoleDef('summoner').ability).learnRolesNote).toBe('为恶魔伪装')
    expect(inferRoleQuickNotes(getWikiRoleDef('king').ability).learnRolesNote).toBe('在场存活')
    expect(inferRoleQuickNotes(getWikiRoleDef('devilsadvocate').ability).chooseNote).toBe('保护其免于被处决')
    expect(inferRoleQuickNotes(getWikiRoleDef('bureaucrat').ability).chooseNote).toBe('投票算作三票')
    expect(inferRoleQuickNotes(getWikiRoleDef('thief').ability).chooseNote).toBe('投票算作负数')
  })
})

describe('abilitySuggestions English localization', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('produces English suggestions, role names, suffixes, and quick notes when locale is en', () => {
    setAppLocale('en', { persist: false })
    expect(inferNumberSuffix(getWikiRoleDef('oracle').ability, 'en')).toBe(
      'dead evil players',
    )
    expect(inferRoleQuickNotes(getWikiRoleDef('fortuneteller').ability, 'en').yesNoNote).toBe(
      'a Demon among them',
    )

    const report = inferAbilitySuggestionReport(
      getWikiRoleDef('washerwoman'),
      { phaseKind: 'night', phaseIndex: 1 },
    )
    expect(report.suggestions.length).toBeGreaterThan(0)
    expect(report.suggestions[0]?.label).not.toMatch(/[\u4e00-\u9fff]/)
    expect(report.abilityText).not.toMatch(/[\u4e00-\u9fff]/)
  })
})

describe('multi-ability focus slot and per-role once-used demotion', () => {
  it('promotes focused role suggestions and applies per-role once-per-game exhaustion independently', () => {
    const usedOnceByRoleId = new Map<string, boolean>([
      ['philosopher', true],
      ['snakecharmer', false],
    ])
    const report = inferPlayerAbilitySuggestionReport(
      getWikiRoleDef('philosopher'),
      [getWikiRoleDef('snakecharmer')],
      {
        phaseKind: 'night',
        phaseIndex: 2,
        focusRoleId: 'snakecharmer',
        usedOnceByRoleId,
      },
    )

    expect(report.primarySuggestions.length).toBeGreaterThan(0)
    expect(report.primarySuggestions[0]?.sourceRoleId).toBe('snakecharmer')
    expect(report.primarySuggestions[0]?.isFocusedSlot).toBe(true)
    expect(
      report.secondarySuggestions.some(
        (s) =>
          s.sourceRoleId === 'philosopher' && s.relevanceReason === '限次已用',
      ),
    ).toBe(true)
  })

  it('ignores negated ability sentences in hasPlayerUsedOnceAbility', () => {
    const match = {
      id: 'm1',
      title: '否定句测试',
      createdAt: '2026-12-12T00:00:00.000Z',
      updatedAt: '2026-12-12T00:00:00.000Z',
      schemaVersion: 1 as const,
      perspective: 'storyteller-omniscient' as const,
      settings: { showSeatNumbers: true, showPrepPhase: true, allowAliases: false },
      script: {
        id: 'test-script',
        name: 'Test',
        origin: { kind: 'official-library' as const },
        roles: [getWikiRoleDef('assassin')],
      },
      phases: [
        { id: 'p0', kind: 'setup' as const, index: 0 },
        { id: 'n1', kind: 'night' as const, index: 1 },
        { id: 'n2', kind: 'night' as const, index: 2 },
      ],
      players: [
        { id: 'p1', seatIndex: 0, name: '刺客甲', roleId: 'assassin' },
      ],
      events: [
        {
          id: 'ev1',
          typeId: 'announce',
          phaseId: 'n2',
          at: '2026-12-12T00:00:00.000Z',
          text: '@#p1今晚未使用能力。',
          actorPlayerIds: ['p1'],
          payload: {},
        },
      ],
    }
    expect(hasPlayerUsedOnceAbility(match, 'n2', 'p1')).toBe(false)
  })
})

describe('205-role full audit regression & English leak guard', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('fixes Balloonist (气球驾驶员) and Sage (贤者) direct recommendations', () => {
    const balloonist = inferAbilitySuggestionReport(getWikiRoleDef('balloonist'))
    expect(balloonist.suggestions[0]?.action).toEqual({
      kind: 'learn-players',
      expectedCount: 1,
    })
    expect(balloonist.suggestions[0]?.label).toContain('角色类型不同')
    expect(
      balloonist.suggestions.some((s) => s.id === 'learn-player-is-role'),
    ).toBe(false)
    expect(inferRoleQuickNotes(getWikiRoleDef('balloonist').ability).learnPlayersNote).toBe(
      '角色类型不同',
    )

    const sage = inferAbilitySuggestionReport(getWikiRoleDef('sage'))
    expect(sage.suggestions[0]?.action).toEqual({
      kind: 'learn-players',
      expectedCount: 2,
    })
    expect(sage.suggestions[0]?.label).toBe('得知 2 名玩家（其中之一是恶魔）')
    expect(
      sage.suggestions.some((s) => s.action.kind === 'learn-two-players-role'),
    ).toBe(false)
  })

  it('fixes N1 vs N2+ timing for Professor, Assassin, Bone Collector, Summoner, and Fangshi', () => {
    for (const id of ['professor', 'assassin', 'bonecollector']) {
      const n1 = inferAbilitySuggestionReport(getWikiRoleDef(id), {
        phaseKind: 'night',
        phaseIndex: 1,
      })
      expect(n1.primarySuggestions).toHaveLength(0)
      expect(n1.secondarySuggestions[0]?.relevanceReason).toBe('次夜起生效')

      const n2 = inferAbilitySuggestionReport(getWikiRoleDef(id), {
        phaseKind: 'night',
        phaseIndex: 2,
      })
      expect(n2.primarySuggestions.length).toBeGreaterThan(0)
    }

    const sumN1 = inferAbilitySuggestionReport(getWikiRoleDef('summoner'), {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    expect(sumN1.primarySuggestions.map((s) => s.action.kind)).toEqual(['learn-roles'])
    expect(
      sumN1.suggestions.some((s) => s.id === 'curated-summoner-create-demon'),
    ).toBe(true)
    expect(sumN1.suggestions.some((s) => s.id === 'role-change')).toBe(false)

    const sumN3 = inferAbilitySuggestionReport(getWikiRoleDef('summoner'), {
      phaseKind: 'night',
      phaseIndex: 3,
    })
    expect(sumN3.primarySuggestions.map((s) => s.id)).toEqual([
      'curated-summoner-create-demon',
    ])
    expect(sumN3.primarySuggestions[0]?.action.kind).toBe('custom-quick-action')

    const fangshiN2 = inferAbilitySuggestionReport(getWikiRoleDef('fangshi'), {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(fangshiN2.primarySuggestions[0]?.action.kind).toBe('learn-roles')
  })

  it('covers Ojo, Dianxiaoer, Bingbi, Dianyuzhang, Geling, Organ Grinder, Puzzlemaster, Cult Leader, and Politician', () => {
    const ojo = inferAbilitySuggestionReport(getWikiRoleDef('ojo'))
    expect(ojo.suggestions[0]?.badge).toBe('条件生效')
    expect(ojo.suggestions[0]?.action).toEqual({
      kind: 'choose-role',
      gainAbilityAfter: false,
      inPlayFollowUp: 'holder-death',
      condition: { kind: 'role-in-play', label: '所选角色在场' },
    })

    const dianxiaoer = inferAbilitySuggestionReport(getWikiRoleDef('dianxiaoer'))
    expect(dianxiaoer.suggestions.map((s) => s.id)).toEqual([
      'learn-players',
      'curated-dianxiaoer-setup',
    ])
    expect(dianxiaoer.suggestions[0]?.label).toBe('首夜得知 2 名玩家（其中 1 人醉酒）')
    expect(
      inferRoleQuickNotes(getWikiRoleDef('dianxiaoer').ability).learnPlayersNote,
    ).toBe('其中有1人醉酒')

    const bingbi = inferAbilitySuggestionReport(getWikiRoleDef('bingbi'))
    expect(bingbi.suggestions[0]?.label).toBe('得知 1 名玩家（日死善良 / 夜死邪恶）')

    const dianyuzhang = inferAbilitySuggestionReport(getWikiRoleDef('dianyuzhang'))
    expect(dianyuzhang.suggestions[0]?.id).toBe('choose-players-deferred')
    expect(dianyuzhang.suggestions[0]?.action).toEqual({
      kind: 'choose-players',
      expectedCount: 3,
      defaultNote: '放置「判罚」标记',
    })

    const geling = inferAbilitySuggestionReport(getWikiRoleDef('geling'))
    expect(geling.suggestions.map((s) => s.id)).toEqual([
      'curated-geling-audience',
      'curated-geling-night-death',
    ])
    expect(geling.suggestions[0]?.timingOverride).toEqual(['day'])

    const organ = inferAbilitySuggestionReport(getWikiRoleDef('organgrinder'))
    expect(organ.suggestions.map((s) => s.id)).toEqual([
      'curated-organgrinder-drunk',
      'curated-organgrinder-sober',
      'curated-organgrinder-tally',
    ])

    const puzzle = inferAbilitySuggestionReport(getWikiRoleDef('puzzlemaster'))
    expect(puzzle.suggestions.map((s) => s.id)).toEqual([
      'curated-puzzlemaster-guess',
      'curated-puzzlemaster-setup',
    ])

    for (const id of ['politician']) {
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(id))
      expect(rep.suggestions.some((s) => s.id === 'curated-politician-endgame')).toBe(true)
    }
  })

  it('eliminates false positives across Snitch, Hatter, gain-ability, and role-change roles', () => {
    expect(inferAbilitySuggestionReport(getWikiRoleDef('snitch')).suggestions.map((s) => s.id)).toEqual([
      'curated-snitch-bluffs',
    ])
    expect(inferAbilitySuggestionReport(getWikiRoleDef('snitch')).suggestions.some((s) => s.action.kind === 'learn-roles')).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('hatter')).suggestions.map((s) => s.id)).toEqual([
      'curated-hatter-tea-party',
    ])
    expect(inferAbilitySuggestionReport(getWikiRoleDef('hatter')).suggestions.some((s) => s.action.kind === 'role-change')).toBe(false)

    for (const id of [
      'amnesiac',
      'barista',
      'boffin',
      'bonecollector',
      'huapi',
      'plaguedoctor',
      'wizard',
    ]) {
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(id))
      expect(rep.suggestions.some((s) => s.id === 'gain-ability')).toBe(false)
    }

    for (const id of [
      'barber',
      'bountyhunter',
      'cacklejack',
      'engineer',
      'fanggu',
      'farmer',
      'humeiniang',
      'imp',
      'kazali',
      'mezepheles',
      'riot',
    ]) {
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(id))
      expect(rep.suggestions.some((s) => s.id === 'role-change')).toBe(false)
    }
  })

  it('has zero Chinese character leaks across all 205 wiki roles and revised variants when locale is en', () => {
    const zhRe = /[\u4e00-\u9fff]/
    setAppLocale('en', { persist: false })
    const allRoleInputs = [
      ...WIKI_ROLE_INDEX.roles.map((r) => ({ id: r.id, name: r.name, ability: r.ability })),
      { id: 'xizigai', name: 'Xizi (Revised)', ability: '' },
      { id: 'jinweijungai', name: 'Jinweijun (Revised)', ability: '' },
    ]
    for (const r of allRoleInputs) {
      const rep = inferAbilitySuggestionReport(
        { id: r.id, name: r.name, ability: r.ability },
        { locale: 'en' },
      )
      for (const s of rep.suggestions) {
        expect(s.label, `${r.id}.${s.id}.label`).not.toMatch(zhRe)
        expect(s.hint, `${r.id}.${s.id}.hint`).not.toMatch(zhRe)
        if (s.badge) expect(s.badge, `${r.id}.${s.id}.badge`).not.toMatch(zhRe)
        if (s.action.kind === 'instant-snippet') {
          expect(
            s.action.buildSnippet('@#p1'),
            `${r.id}.${s.id}.snippet`,
          ).not.toMatch(zhRe)
        }
        if ('defaultNote' in s.action && s.action.defaultNote) {
          expect(
            s.action.defaultNote,
            `${r.id}.${s.id}.defaultNote`,
          ).not.toMatch(zhRe)
        }
        if ('suggestedSuffix' in s.action && s.action.suggestedSuffix) {
          expect(
            s.action.suggestedSuffix,
            `${r.id}.${s.id}.suggestedSuffix`,
          ).not.toMatch(zhRe)
        }
        if (
          'followUp' in s.action &&
          s.action.followUp &&
          typeof s.action.followUp === 'object'
        ) {
          if (s.action.followUp.condition?.label) {
            expect(
              s.action.followUp.condition.label,
              `${r.id}.${s.id}.cond.label`,
            ).not.toMatch(zhRe)
          }
          if (s.action.followUp.kind === 'custom-effect') {
            expect(
              s.action.followUp.checkboxLabel,
              `${r.id}.${s.id}.checkboxLabel`,
            ).not.toMatch(zhRe)
          }
        }
        if (s.action.kind === 'custom-quick-action') {
          expect(s.action.template, `${r.id}.${s.id}.template`).not.toMatch(zhRe)
          for (const step of s.action.steps ?? []) {
            if (step.title) {
              expect(step.title, `${r.id}.${s.id}.${step.id}.title`).not.toMatch(zhRe)
            }
            if (step.kind === 'template') {
              expect(step.template, `${r.id}.${s.id}.${step.id}.template`).not.toMatch(zhRe)
            } else {
              if (step.prompt) {
                expect(step.prompt, `${r.id}.${s.id}.${step.id}.prompt`).not.toMatch(zhRe)
              }
              for (const b of step.branches) {
                expect(b.label, `${r.id}.${s.id}.${b.id}.label`).not.toMatch(zhRe)
                if (b.template) {
                  expect(b.template, `${r.id}.${s.id}.${b.id}.template`).not.toMatch(zhRe)
                }
                for (const sb of b.subBranches ?? []) {
                  expect(sb.label, `${r.id}.${s.id}.${sb.id}.label`).not.toMatch(zhRe)
                  if (sb.template) {
                    expect(sb.template, `${r.id}.${s.id}.${sb.id}.template`).not.toMatch(zhRe)
                  }
                }
              }
            }
          }
        }
      }
    }
  })
})

describe('Curated Batch 1 — Trouble Brewing (22 roles)', () => {
  const tbWikiRoles = WIKI_ROLE_INDEX.roles.filter((r) => r.edition === '暗流涌动')

  it('registers all 22 Trouble Brewing roles with at least 1 suggestion each', () => {
    expect(tbWikiRoles).toHaveLength(22)
    for (const r of tbWikiRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated spec: ${r.id}`).toBeDefined()
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(r.id), { locale: 'zh-CN' })
      expect(rep.suggestions.length, `zero suggestions for ${r.id}`).toBeGreaterThan(0)
    }
  })

  it('Fortune Teller puts 标记干扰项 primary in setup and secondary at night', () => {
    const ft = getTbRole('占卜师')
    const setupRep = inferAbilitySuggestionReport(ft, {
      phaseKind: 'setup',
      phaseIndex: 1,
    })
    expect(setupRep.primarySuggestions.map((s) => s.id)).toEqual(['curated-ft-red-herring'])

    const nightRep = inferAbilitySuggestionReport(ft, {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(nightRep.primarySuggestions.map((s) => s.id)).toEqual(['choose-then-yes-no'])
    expect(nightRep.secondarySuggestions.map((s) => s.id)).toEqual(['curated-ft-red-herring'])
  })

  it('Undertaker activates only on other nights and folds during day or when dead', () => {
    const ut = getTbRole('送葬者')
    expect(
      inferAbilitySuggestionReport(ut, { phaseKind: 'day', phaseIndex: 1 }).primarySuggestions,
    ).toHaveLength(0)
    expect(
      inferAbilitySuggestionReport(ut, { phaseKind: 'night', phaseIndex: 2, actorDead: true })
        .primarySuggestions,
    ).toHaveLength(0)
    expect(
      inferAbilitySuggestionReport(ut, { phaseKind: 'night', phaseIndex: 2, actorDead: false })
        .primarySuggestions.map((s) => s.id),
    ).toEqual(['learn-executed-role'])
  })

  it('Spy splits worksWhileDead per suggestion (grimoire alive-only vs registration while dead)', () => {
    const spy = getTbRole('间谍')
    const aliveNight = inferAbilitySuggestionReport(spy, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: false,
    })
    expect(aliveNight.primarySuggestions.map((s) => s.id)).toEqual([
      'instant-view-grimoire',
      'curated-spy-register',
    ])

    const deadNight = inferAbilitySuggestionReport(spy, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: true,
    })
    expect(deadNight.primarySuggestions.map((s) => s.id)).toEqual(['curated-spy-register'])
    expect(deadNight.secondarySuggestions.map((s) => s.id)).toEqual(['instant-view-grimoire'])
  })

  it('Scarlet Woman is active while alive and folds when dead', () => {
    const sw = getTbRole('红唇女郎')
    expect(
      inferAbilitySuggestionReport(sw, { phaseKind: 'night', phaseIndex: 2, actorDead: false })
        .primarySuggestions.map((s) => s.id),
    ).toEqual(['curated-sw-become-demon'])
    expect(
      inferAbilitySuggestionReport(sw, { phaseKind: 'night', phaseIndex: 2, actorDead: true })
        .primarySuggestions,
    ).toHaveLength(0)
  })

  it('Saint and Mayor support alignment-aware outcome branches compatible with parseVictoryOutcomeFromText', () => {
    const saintGood = inferAbilitySuggestionReport(getTbRole('圣徒'), {
      actorAlignment: 'good',
      phaseKind: 'day',
      phaseIndex: 1,
    }).suggestions[0]!
    const saintEvil = inferAbilitySuggestionReport(getTbRole('圣徒'), {
      actorAlignment: 'evil',
      phaseKind: 'day',
      phaseIndex: 1,
    }).suggestions[0]!

    if (saintGood.action.kind !== 'custom-quick-action' || saintEvil.action.kind !== 'custom-quick-action') {
      throw new Error('Expected Saint curated action')
    }
    const goodStep = saintGood.action.steps![0]!
    const evilStep = saintEvil.action.steps![0]!
    if (goodStep.kind !== 'branch' || evilStep.kind !== 'branch') {
      throw new Error('Expected Saint branch step')
    }
    expect(goodStep.branches[0]?.id).toBe('good-loses')
    expect(evilStep.branches[0]?.id).toBe('evil-loses')

    const goodText = renderCustomQuickActionPipeline(saintGood.action, {
      actorToken: '@#p1',
      branchPicks: { 'saint-lose-team': ['good-loses'] },
      roles: tbWikiRoles.map((r) => getWikiRoleDef(r.id)),
      locale: 'zh-CN',
    })
    const evilText = renderCustomQuickActionPipeline(saintEvil.action, {
      actorToken: '@#p1',
      branchPicks: { 'saint-lose-team': ['evil-loses'] },
      roles: tbWikiRoles.map((r) => getWikiRoleDef(r.id)),
      locale: 'zh-CN',
    })
    expect(goodText).toContain('善良阵营落败')
    expect(goodText).not.toContain('获胜')
    expect(parseVictoryOutcomeFromText(goodText)).toBeNull()
    expect(evilText).toContain('邪恶阵营落败')
    expect(evilText).not.toContain('获胜')
    expect(parseVictoryOutcomeFromText(evilText)).toBeNull()

    const mayorEvil = inferAbilitySuggestionReport(getTbRole('镇长'), {
      actorAlignment: 'evil',
      phaseKind: 'day',
      phaseIndex: 3,
    }).primarySuggestions.find((s) => s.id === 'curated-mayor-win')!
    if (mayorEvil.action.kind !== 'custom-quick-action') throw new Error('Expected Mayor win action')
    const mayorStep = mayorEvil.action.steps![0]!
    if (mayorStep.kind !== 'branch') throw new Error('Expected Mayor branch step')
    expect(mayorStep.branches[0]?.id).toBe('evil-wins')
    const mayorEvilText = renderCustomQuickActionPipeline(mayorEvil.action, {
      actorToken: '@#p1',
      branchPicks: { 'mayor-win-team': ['evil-wins'] },
      roles: tbWikiRoles.map((r) => getWikiRoleDef(r.id)),
      locale: 'zh-CN',
    })
    expect(parseVictoryOutcomeFromText(mayorEvilText)?.winner).toBe('evil')
  })

  it('Virgin nomination links to Undertaker & timeline lostOwnAbility and demotes after once-per-game use', () => {
    const virgin = getTbRole('贞洁者')
    const used = new Set(['curated-virgin-nomination'])
    const demoted = inferAbilitySuggestionReport(virgin, {
      phaseKind: 'day',
      phaseIndex: 1,
      usedCustomQuickActionIds: used,
    })
    expect(demoted.primarySuggestions).toHaveLength(0)
    expect(demoted.secondarySuggestions[0]?.relevanceReason).toBe('限次已用')

    const rep = inferAbilitySuggestionReport(virgin, { phaseKind: 'day', phaseIndex: 1 })
    const act = rep.primarySuggestions[0]!.action
    if (act.kind !== 'custom-quick-action') throw new Error('Expected Virgin custom action')
    const roles = tbWikiRoles.map((r) => getWikiRoleDef(r.id))
    const text = renderCustomQuickActionPipeline(act, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'virgin-outcome': ['townsfolk'] },
      roles,
      locale: 'zh-CN',
    })
    const testMatch: Match = {
      schemaVersion: 1,
      id: 'm-virgin',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'tb',
        origin: { kind: 'official-library', editionId: 'tb' },
        name: '暗流涌动',
        roles,
      },
      players: [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'virgin' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'chef' },
      ],
      phases: [{ id: 'd1', kind: 'day', index: 1, label: '第 1 天' }],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-21T00:00:00.000Z',
          payload: {},
          text,
        },
      ],
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }
    expect(findRecentExecutedPlayerId(testMatch, 'd1')).toBe('p2')
    const tl = derivePlayerTimeline(testMatch)
    expect(tl.latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)

    const survivedText = renderCustomQuickActionPipeline(act, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'virgin-outcome': ['townsfolk-survived'] },
      roles,
      locale: 'zh-CN',
    })
    const survivedMatch: Match = {
      ...testMatch,
      id: 'm-virgin-survived',
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-21T00:00:00.000Z',
          payload: {},
          text: survivedText,
        },
      ],
    }
    expect(findRecentExecutedPlayerId(survivedMatch, 'd1')).toBeUndefined()
    expect(deriveLivePlayerStatuses(survivedMatch).byPlayerId.get('p2')?.dead).toBe(false)
    expect(derivePlayerTimeline(survivedMatch).latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)
    expect(
      collectCustomQuickActionPipelineStatusEffects(act, { 'virgin-outcome': ['townsfolk-survived'] }, { values: { target: 'p2' } }),
    ).toEqual([])
  })

  it('Imp folds when dead and starpass updates the chosen Minion to imp in timeline', () => {
    const imp = getTbRole('小恶魔')
    expect(
      inferAbilitySuggestionReport(imp, { phaseKind: 'night', phaseIndex: 2, actorDead: true })
        .primarySuggestions,
    ).toHaveLength(0)
    const starpass = inferAbilitySuggestionReport(imp, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: false,
    }).primarySuggestions.find((s) => s.id === 'curated-imp-starpass')!
    if (starpass.action.kind !== 'custom-quick-action') throw new Error('Expected Imp starpass')
    const roles = tbWikiRoles.map((r) => getWikiRoleDef(r.id))
    const text = renderCustomQuickActionPipeline(starpass.action, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      roles,
      locale: 'zh-CN',
    })
    const testMatch: Match = {
      schemaVersion: 1,
      id: 'm-imp',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'tb',
        origin: { kind: 'official-library', editionId: 'tb' },
        name: '暗流涌动',
        roles,
      },
      players: [
        { id: 'p1', name: '恶魔甲', seatIndex: 0, roleId: 'imp' },
        { id: 'p2', name: '爪牙乙', seatIndex: 1, roleId: 'poisoner' },
      ],
      phases: [{ id: 'n2', kind: 'night', index: 2, label: '第 2 夜' }],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-21T00:00:00.000Z',
          payload: {},
          text,
        },
      ],
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }
    const tl = derivePlayerTimeline(testMatch)
    expect(tl.latestPlayers.find((p) => p.id === 'p2')?.roleId).toBe('imp')
  })
})

describe('Curated Batch 2 — Bad Moon Rising (25 roles)', () => {
  const bmrWikiRoles = WIKI_ROLE_INDEX.roles.filter((r) => r.edition === '黯月初升')
  const bmrRoles = bmrWikiRoles.map((r) => getWikiRoleDef(r.id))

  it('registers all 25 Bad Moon Rising roles with at least 1 suggestion each', () => {
    expect(bmrWikiRoles).toHaveLength(25)
    for (const r of bmrWikiRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated spec: ${r.id}`).toBeDefined()
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(r.id), { locale: 'zh-CN' })
      expect(rep.suggestions.length, `zero suggestions for ${r.id}`).toBeGreaterThan(0)
    }
  })

  it('enforces alive-only for Grandmother, Minstrel, and Mastermind while keeping Zombuul active on other nights', () => {
    for (const [id, phaseKind, phaseIndex] of [
      ['grandmother', 'night', 2],
      ['minstrel', 'day', 1],
      ['mastermind', 'day', 2],
    ] as const) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind,
          phaseIndex,
          actorDead: true,
        }).primarySuggestions,
        `${id} should fold when dead`,
      ).toHaveLength(0)
    }

    const zombuulDeadNight = inferAbilitySuggestionReport(getWikiRoleDef('zombuul'), {
      phaseKind: 'night',
      phaseIndex: 3,
      actorDead: true,
      alreadyUsedOnceAbility: true,
      usedCustomQuickActionIds: new Set(['curated-zombuul-first-death']),
    })
    expect(zombuulDeadNight.primarySuggestions.map((s) => s.id)).toEqual([
      'choose-then-death',
    ])
    expect(
      zombuulDeadNight.secondarySuggestions.some(
        (s) => s.id === 'curated-zombuul-first-death' && s.relevanceReason === '限次已用',
      ),
    ).toBe(true)

    const zombuulDeadDay = inferAbilitySuggestionReport(getWikiRoleDef('zombuul'), {
      phaseKind: 'day',
      phaseIndex: 2,
      actorDead: true,
    })
    expect(zombuulDeadDay.primarySuggestions).toHaveLength(0)
    expect(
      zombuulDeadDay.secondarySuggestions.some((s) => s.id === 'choose-then-death'),
    ).toBe(true)
  })

  it('aligns phase timing for Gossip, Professor, Assassin, Shabaloth, Godfather, Tinker, and Moonchild', () => {
    const gossipN1 = inferAbilitySuggestionReport(getWikiRoleDef('gossip'), {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    expect(gossipN1.primarySuggestions).toHaveLength(0)
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('gossip'), {
        phaseKind: 'day',
        phaseIndex: 1,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['curated-gossip-statement'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('gossip'), {
        phaseKind: 'night',
        phaseIndex: 2,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['curated-gossip-kill'])

    for (const id of ['professor', 'assassin', 'shabaloth']) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 1,
        }).primarySuggestions,
      ).toHaveLength(0)
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 2,
        }).primarySuggestions.length,
      ).toBeGreaterThan(0)
    }

    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('godfather'), {
        phaseKind: 'setup',
        phaseIndex: 0,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['curated-godfather-setup'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('godfather'), {
        phaseKind: 'night',
        phaseIndex: 1,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['learn-roles', 'instant-no-outsiders'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('godfather'), {
        phaseKind: 'night',
        phaseIndex: 2,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['choose-then-death'])

    for (const phaseKind of ['day', 'night'] as const) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef('tinker'), {
          phaseKind,
          phaseIndex: 1,
        }).primarySuggestions.map((s) => s.id),
      ).toEqual(['curated-tinker-die'])
    }

    const mcDeadDay = inferAbilitySuggestionReport(getWikiRoleDef('moonchild'), {
      phaseKind: 'day',
      phaseIndex: 1,
      actorDead: true,
    })
    expect(mcDeadDay.primarySuggestions.map((s) => s.id)).toEqual([
      'choose-players-deferred',
    ])
    expect(mcDeadDay.secondarySuggestions.map((s) => s.id)).toEqual([
      'curated-moonchild-night-kill',
    ])
    const mcDeadN2 = inferAbilitySuggestionReport(getWikiRoleDef('moonchild'), {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: true,
    })
    expect(mcDeadN2.primarySuggestions.map((s) => s.id)).toContain(
      'curated-moonchild-night-kill',
    )
  })

  it('applies exact multi-step status patches for Innkeeper, Pukka, Goon, and Shabaloth, and provides 3 Po actions', () => {
    const ikAction = inferAbilitySuggestionReport(getWikiRoleDef('innkeeper')).suggestions[0]!.action
    if (ikAction.kind !== 'custom-quick-action') throw new Error('Expected Innkeeper action')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        ikAction,
        { 'ik-drunk': ['drunk-1'] },
        { values: { 'target:1': 'p2', 'target:2': 'p3' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([{ playerId: 'p2', statusId: 'drunk', op: 'add' }])
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        ikAction,
        { 'ik-drunk': ['drunk-none'] },
        { values: { 'target:1': 'p2', 'target:2': 'p3' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([])

    const pukkaAction = inferAbilitySuggestionReport(getWikiRoleDef('pukka')).suggestions[0]!.action
    if (pukkaAction.kind !== 'custom-quick-action') throw new Error('Expected Pukka action')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        pukkaAction,
        {},
        { values: { 'target:1': 'p2', 'target:2': 'p3' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
      { playerId: 'p3', statusId: 'dead', op: 'add' },
    ])

    const goonAction = inferAbilitySuggestionReport(getWikiRoleDef('goon')).suggestions[0]!.action
    if (goonAction.kind !== 'custom-quick-action') throw new Error('Expected Goon action')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        goonAction,
        { 'goon-alignment': ['to-evil'] },
        { values: { target: 'p2' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([{ playerId: 'p2', statusId: 'drunk', op: 'add' }])
    const goonText = renderCustomQuickActionPipeline(goonAction, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'goon-alignment': ['to-evil'] },
      roles: bmrRoles,
      locale: 'zh-CN',
    })
    const goonMatch: Match = {
      schemaVersion: 1,
      id: 'm-goon',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'bmr',
        origin: { kind: 'official-library', editionId: 'bmr' },
        name: '黯月初升',
        roles: bmrRoles,
      },
      players: [
        { id: 'p1', name: '莽夫甲', seatIndex: 0, roleId: 'goon' },
        { id: 'p2', name: '刺客乙', seatIndex: 1, roleId: 'assassin' },
      ],
      phases: [{ id: 'n2', kind: 'night', index: 2, label: '第 2 夜' }],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: goonText,
        },
      ],
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
    expect(derivePlayerTimeline(goonMatch).latestPlayers.find((p) => p.id === 'p1')?.alignment).toBe('evil')

    const shabRevive = inferAbilitySuggestionReport(getWikiRoleDef('shabaloth')).suggestions.find(
      (s) => s.id === 'curated-shabaloth-regurgitate',
    )!
    if (shabRevive.action.kind !== 'custom-quick-action') throw new Error('Expected Shabaloth revive')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        shabRevive.action,
        {},
        { values: { target: 'p2' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([{ playerId: 'p2', statusId: 'alive', op: 'add' }])

    const poN2 = inferAbilitySuggestionReport(getWikiRoleDef('po'), {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(poN2.primarySuggestions.map((s) => s.id)).toEqual([
      'choose-then-death',
      'curated-po-charge',
      'curated-po-triple-kill',
    ])
  })

  it('Mastermind 3 branches map to exact victory outcomes and survived-execution snippets do not trigger executed lookup', () => {
    const mmOutcome = inferAbilitySuggestionReport(getWikiRoleDef('mastermind')).suggestions.find(
      (s) => s.id === 'curated-mm-day-outcome',
    )!
    if (mmOutcome.action.kind !== 'custom-quick-action') throw new Error('Expected Mastermind outcome')
    for (const [branchId, expectedSubstring] of [
      ['good-executed', '善良阵营落败'],
      ['evil-executed', '邪恶阵营落败'],
      ['no-execution', '主谋日无人被处决'],
    ] as const) {
      const text = renderCustomQuickActionPipeline(mmOutcome.action, {
        actorToken: '@#p1',
        values: { target: 'p2' },
        branchPicks: { 'mm-outcome': [branchId] },
        roles: bmrRoles,
        locale: 'zh-CN',
      })
      expect(text, branchId).toContain(expectedSubstring)
      expect(text, branchId).not.toContain('获胜')
      expect(parseVictoryOutcomeFromText(text), branchId).toBeNull()
    }

    const survivedTexts = [
      '@#p2被处决，但因@#p1能力免于死亡',
      '@#p2被处决，但因弄臣能力首次免于死亡',
      '@#p2被处决，但因水手能力免于死亡',
    ]
    for (const [idx, text] of survivedTexts.entries()) {
      const m: Match = {
        schemaVersion: 1,
        id: `m-survive-${idx}`,
        perspective: 'storyteller-omniscient',
        settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
        script: {
          id: 'bmr',
          origin: { kind: 'official-library', editionId: 'bmr' },
          name: '黯月初升',
          roles: bmrRoles,
        },
        players: [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'pacifist' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'fool' },
        ],
        phases: [{ id: 'd1', kind: 'day', index: 1, label: '第 1 天' }],
        events: [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: 'd1',
            at: '2026-12-22T00:00:00.000Z',
            payload: {},
            text,
          },
        ],
        createdAt: '2026-12-22T00:00:00.000Z',
        updatedAt: '2026-12-22T00:00:00.000Z',
      }
      expect(findRecentExecutedPlayerId(m, 'd1'), text).toBeUndefined()
    }
  })
})

describe('Curated Batch 3 — Sects & Violets (25 roles)', () => {
  const snvWikiRoles = WIKI_ROLE_INDEX.roles.filter((r) => r.edition === '梦殒春宵')
  const snvRoles = snvWikiRoles.map((r) => getWikiRoleDef(r.id))

  it('registers all 25 Sects & Violets roles with at least 1 suggestion each', () => {
    expect(snvWikiRoles).toHaveLength(25)
    for (const r of snvWikiRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated spec: ${r.id}`).toBeDefined()
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(r.id), { locale: 'zh-CN' })
      expect(rep.suggestions.length, `zero suggestions for ${r.id}`).toBeGreaterThan(0)
    }
  })

  it('applies user overrides for Savant (#8), Juggler (#12), and Evil Twin (#18)', () => {
    // 8. 博学者: only 1 curated 2-statement suggestion, non-oncePerGame
    const savant = inferAbilitySuggestionReport(getWikiRoleDef('savant'), {
      phaseKind: 'day',
      phaseIndex: 2,
      alreadyUsedOnceAbility: true,
    })
    expect(savant.mechanics?.oncePerGame).toBe(false)
    expect(savant.primarySuggestions.map((s) => s.id)).toEqual(['curated-savant-visit-info'])
    expect(savant.secondarySuggestions).toHaveLength(0)

    // 12. 杂耍艺人: 1-5 player-role guess pairs on day, independent once-per-game does not demote night count
    const jugglerDay = inferAbilitySuggestionReport(getWikiRoleDef('juggler'), {
      phaseKind: 'day',
      phaseIndex: 1,
    })
    expect(jugglerDay.primarySuggestions.map((s) => s.id)).toEqual(['curated-juggler-guesses'])
    const jugglerAction = jugglerDay.primarySuggestions[0]!.action
    if (jugglerAction.kind !== 'custom-quick-action') throw new Error('Expected Juggler action')
    const branchStep = jugglerAction.steps![0]!
    if (branchStep.kind !== 'branch') throw new Error('Expected Juggler branch step')
    expect(branchStep.branches.map((b) => b.id)).toEqual([
      'count-1',
      'count-2',
      'count-3',
      'count-4',
      'count-5',
    ])
    const jugglerText3 = renderCustomQuickActionPipeline(jugglerAction, {
      actorToken: '@#p1',
      values: {
        'target:1': 'p2',
        'role:1': 'clockmaker',
        'target:2': 'p3',
        'role:2': 'dreamer',
        'target:3': 'p4',
        'role:3': 'vortox',
      },
      branchPicks: { 'juggler-guess-count': ['count-3'] },
      roles: snvRoles,
      locale: 'zh-CN',
    })
    expect(jugglerText3).toContain('@#p2是@钟表匠')
    expect(jugglerText3).toContain('@#p3是@筑梦师')
    expect(jugglerText3).toContain('@#p4是@涡流')
    const jugglerMatch: Match = {
      schemaVersion: 1,
      id: 'm-juggler',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'snv',
        origin: { kind: 'official-library', editionId: 'snv' },
        name: '梦殒春宵',
        roles: snvRoles,
      },
      players: [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'juggler' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'savant' },
        { id: 'p3', name: '丙', seatIndex: 2, roleId: 'artist' },
        { id: 'p4', name: '丁', seatIndex: 3, roleId: 'oracle' },
      ],
      phases: [{ id: 'd1', kind: 'day', index: 1, label: '第 1 天' }],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: jugglerText3,
        },
      ],
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
    expect(derivePlayerTimeline(jugglerMatch).latestPlayers.find((p) => p.id === 'p2')?.roleId).toBe('savant')

    const jugglerDayUsed = inferAbilitySuggestionReport(getWikiRoleDef('juggler'), {
      phaseKind: 'day',
      phaseIndex: 2,
      usedCustomQuickActionIds: new Set(['curated-juggler-guesses']),
    })
    expect(jugglerDayUsed.primarySuggestions).toHaveLength(0)
    expect(jugglerDayUsed.secondarySuggestions[0]?.relevanceReason).toBe('限次已用')

    const jugglerN2AfterGuess = inferAbilitySuggestionReport(getWikiRoleDef('juggler'), {
      phaseKind: 'night',
      phaseIndex: 2,
      usedCustomQuickActionIds: new Set(['curated-juggler-guesses']),
    })
    expect(jugglerN2AfterGuess.primarySuggestions.map((s) => s.id)).toEqual(['learn-number'])

    // 18. 镜像双子: mutual learn on N1, Good Twin execution wins for Evil on day
    const etN1 = inferAbilitySuggestionReport(getWikiRoleDef('eviltwin'), {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    expect(etN1.primarySuggestions.map((s) => s.id)).toEqual(['curated-eviltwin-mutual-learn'])
    const etLearnAction = etN1.primarySuggestions[0]!.action
    if (etLearnAction.kind !== 'custom-quick-action') throw new Error('Expected Evil Twin learn action')
    const etLearnText = renderCustomQuickActionPipeline(etLearnAction, {
      actorToken: '@#p1',
      values: { target: 'p2', role: 'clockmaker' },
      roles: snvRoles,
      locale: 'zh-CN',
    })
    expect(etLearnText).toContain('@#p1得知了@#p2是@钟表匠')
    expect(etLearnText).toContain('@#p2得知了@#p1是@镜像双子')

    const etDay = inferAbilitySuggestionReport(getWikiRoleDef('eviltwin'), {
      phaseKind: 'day',
      phaseIndex: 2,
    })
    expect(etDay.primarySuggestions.map((s) => s.id)).toEqual(['curated-eviltwin-good-executed'])
    const etExecAction = etDay.primarySuggestions[0]!.action
    if (etExecAction.kind !== 'custom-quick-action') throw new Error('Expected Evil Twin execution action')
    const etExecText = renderCustomQuickActionPipeline(etExecAction, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      roles: snvRoles,
      locale: 'zh-CN',
    })
    expect(parseVictoryOutcomeFromText(etExecText)?.winner).toBe('evil')
  })

  it('aligns timing and dead-state behavior for Flowergirl, Town Crier, Cerenovus, Sweetheart, Barber, and Vigormortis', () => {
    for (const id of ['flowergirl', 'towncrier']) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'day',
          phaseIndex: 1,
        }).primarySuggestions,
      ).toHaveLength(0)
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 2,
        }).primarySuggestions.map((s) => s.id),
      ).toEqual(['learn-yes-no'])
    }

    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('cerenovus'), {
        phaseKind: 'night',
        phaseIndex: 1,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['choose-player-role-mad'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('cerenovus'), {
        phaseKind: 'day',
        phaseIndex: 1,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['curated-cerenovus-mad-execute'])

    for (const id of ['sweetheart', 'barber']) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 2,
          actorDead: false,
        }).primarySuggestions,
      ).toHaveLength(0)
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 2,
          actorDead: true,
        }).primarySuggestions.length,
      ).toBeGreaterThan(0)
    }

    // Barber swap updates both players in timeline
    const barberAction = inferAbilitySuggestionReport(getWikiRoleDef('barber'), {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: true,
    }).primarySuggestions[0]!.action
    if (barberAction.kind !== 'custom-quick-action') throw new Error('Expected Barber action')
    const barberText = renderCustomQuickActionPipeline(barberAction, {
      actorToken: '@#p1',
      values: {
        'target:1': 'p2',
        'role:1': 'oracle',
        'target:2': 'p3',
        'role:2': 'dreamer',
      },
      branchPicks: { 'barber-outcome': ['swap'] },
      roles: snvRoles,
      locale: 'zh-CN',
    })
    const barberMatch: Match = {
      schemaVersion: 1,
      id: 'm-barber',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'snv',
        origin: { kind: 'official-library', editionId: 'snv' },
        name: '梦殒春宵',
        roles: snvRoles,
      },
      players: [
        { id: 'p1', name: '理发师', seatIndex: 0, roleId: 'barber' },
        { id: 'p2', name: '甲', seatIndex: 1, roleId: 'dreamer' },
        { id: 'p3', name: '乙', seatIndex: 2, roleId: 'oracle' },
      ],
      phases: [{ id: 'n2', kind: 'night', index: 2, label: '第 2 夜' }],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: barberText,
        },
      ],
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
    const barberTl = derivePlayerTimeline(barberMatch).latestPlayers
    expect(barberTl.find((p) => p.id === 'p2')?.roleId).toBe('oracle')
    expect(barberTl.find((p) => p.id === 'p3')?.roleId).toBe('dreamer')

    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('vigormortis'), {
        phaseKind: 'night',
        phaseIndex: 2,
        actorDead: true,
      }).primarySuggestions,
    ).toHaveLength(0)
  })

  it('supports Klutz alignment-aware outcomes, Mutant/Cerenovus executions, Vortox, No Dashii, Fang Gu, and Vigormortis patches', () => {
    const klutzGood = inferAbilitySuggestionReport(getWikiRoleDef('klutz'), {
      actorAlignment: 'good',
      phaseKind: 'day',
      phaseIndex: 2,
      actorDead: true,
    }).primarySuggestions[0]!
    const klutzEvil = inferAbilitySuggestionReport(getWikiRoleDef('klutz'), {
      actorAlignment: 'evil',
      phaseKind: 'day',
      phaseIndex: 2,
      actorDead: true,
    }).primarySuggestions[0]!
    if (klutzGood.action.kind !== 'custom-quick-action' || klutzEvil.action.kind !== 'custom-quick-action') {
      throw new Error('Expected Klutz actions')
    }
    const kgBranch = klutzGood.action.steps![1]!
    const keBranch = klutzEvil.action.steps![1]!
    if (kgBranch.kind !== 'branch' || keBranch.kind !== 'branch') {
      throw new Error('Expected Klutz branch steps')
    }
    expect(kgBranch.branches.map((b) => b.id)).toEqual(['safe', 'good-loses', 'evil-loses'])
    expect(keBranch.branches.map((b) => b.id)).toEqual(['safe', 'evil-loses', 'good-loses'])

    const kgEvilTarget = renderCustomQuickActionPipeline(klutzGood.action, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'klutz-outcome': ['good-loses'] },
      roles: snvRoles,
      locale: 'zh-CN',
    })
    expect(kgEvilTarget).toContain('善良阵营落败')
    expect(kgEvilTarget).not.toContain('获胜')
    expect(parseVictoryOutcomeFromText(kgEvilTarget)).toBeNull()

    const keEvilTarget = renderCustomQuickActionPipeline(klutzEvil.action, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'klutz-outcome': ['evil-loses'] },
      roles: snvRoles,
      locale: 'zh-CN',
    })
    expect(keEvilTarget).toContain('邪恶阵营落败')
    expect(keEvilTarget).not.toContain('获胜')
    expect(parseVictoryOutcomeFromText(keEvilTarget)).toBeNull()

    // Mutant & Cerenovus execution snippets match findRecentExecutedPlayerId
    for (const text of [
      '@#p2死于处决（因疯狂证明自己是外来者）',
      '@#p2死于处决（因违反@#p1的疯狂要求）',
    ]) {
      const m: Match = {
        schemaVersion: 1,
        id: 'm-exec',
        perspective: 'storyteller-omniscient',
        settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
        script: {
          id: 'snv',
          origin: { kind: 'official-library', editionId: 'snv' },
          name: '梦殒春宵',
          roles: snvRoles,
        },
        players: [
          { id: 'p1', name: '洗脑师', seatIndex: 0, roleId: 'cerenovus' },
          { id: 'p2', name: '甲', seatIndex: 1, roleId: 'mutant' },
        ],
        phases: [{ id: 'd1', kind: 'day', index: 1, label: '第 1 天' }],
        events: [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: 'd1',
            at: '2026-12-22T00:00:00.000Z',
            payload: {},
            text,
          },
        ],
        createdAt: '2026-12-22T00:00:00.000Z',
        updatedAt: '2026-12-22T00:00:00.000Z',
      }
      expect(findRecentExecutedPlayerId(m, 'd1')).toBe('p2')
    }

    // Vortox setup false info rule (zh-CN + en zero CJK)
    const vortoxSetupZh = inferAbilitySuggestionReport(getWikiRoleDef('vortox'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'zh-CN',
    }).primarySuggestions[0]!
    expect(vortoxSetupZh.id).toBe('curated-vortox-false-info')
    if (vortoxSetupZh.action.kind !== 'instant-snippet') throw new Error('Expected Vortox setup instant snippet')
    const vortoxSetupZhText = vortoxSetupZh.action.buildSnippet('@#p1')
    expect(vortoxSetupZhText.startsWith('@#p1')).toBe(true)
    expect(vortoxSetupZhText).toContain('所有镇民玩家的能力都会产生错误信息')
    expect(parseVictoryOutcomeFromText(vortoxSetupZhText)).toBeNull()

    const vortoxSetupEn = inferAbilitySuggestionReport(getWikiRoleDef('vortox'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'en',
    }).primarySuggestions[0]!
    expect(vortoxSetupEn.id).toBe('curated-vortox-false-info')
    if (vortoxSetupEn.action.kind !== 'instant-snippet') throw new Error('Expected Vortox setup EN instant snippet')
    const vortoxSetupEnText = vortoxSetupEn.action.buildSnippet('@#p1')
    expect(/[\u4e00-\u9fff]/.test(vortoxSetupEn.label)).toBe(false)
    expect(/[\u4e00-\u9fff]/.test(vortoxSetupEn.hint ?? '')).toBe(false)
    expect(/[\u4e00-\u9fff]/.test(vortoxSetupEn.badge ?? '')).toBe(false)
    expect(/[\u4e00-\u9fff]/.test(vortoxSetupEnText)).toBe(false)
    expect(parseVictoryOutcomeFromText(vortoxSetupEnText)).toBeNull()

    // Vortox other-nights primary remains night kill
    const vortoxNight = inferAbilitySuggestionReport(getWikiRoleDef('vortox'), {
      phaseKind: 'night',
      phaseIndex: 2,
    }).primarySuggestions[0]!
    expect(vortoxNight.id).toBe('choose-then-death')

    // Vortox no-execution day win
    const vortoxDay = inferAbilitySuggestionReport(getWikiRoleDef('vortox'), {
      phaseKind: 'day',
      phaseIndex: 1,
    }).primarySuggestions[0]!
    expect(vortoxDay.id).toBe('curated-vortox-no-execution')
    if (vortoxDay.action.kind !== 'instant-snippet') throw new Error('Expected Vortox instant snippet')
    expect(parseVictoryOutcomeFromText(vortoxDay.action.buildSnippet('@#p1'))?.winner).toBe('evil')

    // No Dashii setup poisons both neighboring Townsfolk
    const ndSetup = inferAbilitySuggestionReport(getWikiRoleDef('nodashii'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions[0]!
    if (ndSetup.action.kind !== 'custom-quick-action') throw new Error('Expected No Dashii setup')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        ndSetup.action,
        {},
        { values: { 'target:1': 'p2', 'target:2': 'p3' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
      { playerId: 'p3', statusId: 'poisoned', op: 'add' },
    ])

    // Fang Gu setup & night smart link
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('fanggu'), {
        phaseKind: 'setup',
        phaseIndex: 0,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['curated-fanggu-setup'])
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('fanggu'), {
        phaseKind: 'night',
        phaseIndex: 2,
      }).primarySuggestions.map((s) => s.id),
    ).toEqual(['choose-fanggu-kill'])

    // Vigormortis kills minion (target1) & poisons ONLY neighboring Townsfolk (target2)
    const vigorMinion = inferAbilitySuggestionReport(getWikiRoleDef('vigormortis'), {
      phaseKind: 'night',
      phaseIndex: 2,
    }).primarySuggestions.find((s) => s.id === 'curated-vigor-kill-minion')!
    if (vigorMinion.action.kind !== 'custom-quick-action') throw new Error('Expected Vigormortis minion kill')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        vigorMinion.action,
        { 'vigor-poison-neighbor': ['poison-neighbor'] },
        { values: { 'target:1': 'p2', 'target:2': 'p3' }, actorPlayerIds: ['p1'] },
      ),
    ).toEqual([
      { playerId: 'p2', statusId: 'dead', op: 'add' },
      { playerId: 'p3', statusId: 'poisoned', op: 'add' },
    ])
  })
})

describe('Curated Batch 4 — Experimental Townsfolk (30 roles)', () => {
  const expTfWikiRoles = WIKI_ROLE_INDEX.roles.filter(
    (r) => r.edition === '实验性角色' && r.faction === 'townsfolk',
  )
  const expTfRoles = expTfWikiRoles.map((r) => getWikiRoleDef(r.id))

  it('registers all 30 Experimental Townsfolk with at least 1 suggestion each', () => {
    expect(expTfWikiRoles).toHaveLength(30)
    for (const r of expTfWikiRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated spec: ${r.id}`).toBeDefined()
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(r.id), { locale: 'zh-CN' })
      expect(rep.suggestions.length, `zero suggestions for ${r.id}`).toBeGreaterThan(0)
    }
  })

  it('applies user overrides for Acrobat (#1), Alsaahir (#3), Amnesiac (#4), Lycanthrope (#20), and Pixie (#24)', () => {
    // 1. 杂技演员: includes the Drunk wordplay condition
    const acrobat = inferAbilitySuggestionReport(getWikiRoleDef('acrobat')).suggestions[0]!
    if (acrobat.action.kind !== 'choose-players') throw new Error('Expected Acrobat choose-players')
    expect(acrobat.action.followUp?.condition?.label).toBe('当晚他醉酒、中毒或真实角色为酒鬼')

    // 3. 戏法师: non-oncePerGame, 4 evil-composition shapes (no specific role needed)
    const alsaahir = inferAbilitySuggestionReport(getWikiRoleDef('alsaahir'), {
      phaseKind: 'day',
      phaseIndex: 2,
      alreadyUsedOnceAbility: true,
    })
    expect(alsaahir.mechanics?.oncePerGame).toBe(false)
    expect(alsaahir.primarySuggestions.map((s) => s.id)).toEqual(['curated-alsaahir-guess'])
    const alsAction = alsaahir.primarySuggestions[0]!.action
    if (alsAction.kind !== 'custom-quick-action') throw new Error('Expected Alsaahir action')
    const shapeStep = alsAction.steps![0]!
    if (shapeStep.kind !== 'branch') throw new Error('Expected Alsaahir branch step')
    expect(shapeStep.branches.map((b) => b.id)).toEqual([
      'demon-and-minions',
      'minions-only',
      'demons-only',
      'no-evil',
    ])
    const multiDemonText = renderCustomQuickActionPipeline(alsAction, {
      actorToken: '@#p1',
      values: { 'players:1': ['p2', 'p3'], 'players:2': ['p4'] },
      branchPicks: {
        'alsaahir-guess-shape': ['demon-and-minions'],
        'alsaahir-outcome': ['right'],
      },
      roles: expTfRoles,
      locale: 'zh-CN',
    })
    expect(multiDemonText).toContain('@#p2、@#p3是恶魔')
    expect(multiDemonText).toContain('@#p4是爪牙')
    expect(parseVictoryOutcomeFromText(multiDemonText)?.winner).toBe('good')

    const noDemonText = renderCustomQuickActionPipeline(alsAction, {
      actorToken: '@#p1',
      values: { 'players:2': ['p4', 'p5'] },
      branchPicks: {
        'alsaahir-guess-shape': ['minions-only'],
        'alsaahir-outcome': ['wrong'],
      },
      roles: expTfRoles,
      locale: 'zh-CN',
    })
    expect(noDemonText).toContain('场上无恶魔')
    expect(noDemonText).toContain('@#p4、@#p5是爪牙')

    const noEvilText = renderCustomQuickActionPipeline(alsAction, {
      actorToken: '@#p1',
      branchPicks: {
        'alsaahir-guess-shape': ['no-evil'],
        'alsaahir-outcome': ['right'],
      },
      roles: expTfRoles,
      locale: 'zh-CN',
    })
    expect(noEvilText).toContain('没有恶魔也没有爪牙')
    expect(parseVictoryOutcomeFromText(noEvilText)?.winner).toBe('good')

    // 4. 失忆者: exact 4 accuracy options + setup ability authoring
    const amnDay = inferAbilitySuggestionReport(getWikiRoleDef('amnesiac'), {
      phaseKind: 'day',
      phaseIndex: 1,
    })
    expect(amnDay.primarySuggestions.map((s) => s.id)).toEqual(['curated-amnesiac-guess'])
    const amnAction = amnDay.primarySuggestions[0]!.action
    if (amnAction.kind !== 'custom-quick-action') throw new Error('Expected Amnesiac action')
    expect(amnAction.template).toContain('无关|有关|接近|完美')

    const amnSetup = inferAbilitySuggestionReport(getWikiRoleDef('amnesiac'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    })
    expect(amnSetup.primarySuggestions.map((s) => s.id)).toEqual(['curated-amnesiac-setup'])
    expect(amnSetup.primarySuggestions[0]?.label).toBe('开局为失忆者编写能力')

    // 20. 半兽人: setup marker 【失足】
    const lycSetup = inferAbilitySuggestionReport(getWikiRoleDef('lycanthrope'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    })
    expect(lycSetup.primarySuggestions.map((s) => s.id)).toEqual(['curated-lycanthrope-faux-paw'])
    expect(lycSetup.primarySuggestions[0]?.label).toContain('失足')
    expect(lycSetup.primarySuggestions[0]?.action.kind).toBe('custom-quick-action')
    if (lycSetup.primarySuggestions[0]?.action.kind === 'custom-quick-action') {
      expect(
        renderCustomQuickActionPipeline(lycSetup.primarySuggestions[0].action, {
          actorToken: '@#p1',
          values: { target: 'p2' },
          roles: [],
          locale: 'zh-CN',
        }),
      ).toBe('@#p2是@#p1的「失足」')
    }

    const lycSetupEn = inferAbilitySuggestionReport(getWikiRoleDef('lycanthrope'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'en',
    })
    const lycEnAct = lycSetupEn.primarySuggestions[0]?.action
    expect(lycEnAct?.kind).toBe('custom-quick-action')
    if (lycEnAct?.kind === 'custom-quick-action') {
      expect(
        renderCustomQuickActionPipeline(lycEnAct, {
          actorToken: '@#p1',
          values: { target: 'p2' },
          roles: [],
          locale: 'en',
        }),
      ).toBe("@#p2 is @#p1's Faux Paw")
    }

    const lycNight = inferAbilitySuggestionReport(getWikiRoleDef('lycanthrope'), {
      phaseKind: 'night',
      phaseIndex: 2,
    })
    expect(lycNight.primarySuggestions.map((s) => s.id)).toEqual(['choose-then-death'])
    expect(lycNight.secondarySuggestions.map((s) => s.id)).toEqual(['curated-lycanthrope-faux-paw'])

    // 24. 小精灵: setup marker 【榜样】, N1 learn-roles, folds when dead
    const pixieSetup = inferAbilitySuggestionReport(getWikiRoleDef('pixie'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    })
    expect(pixieSetup.primarySuggestions.map((s) => s.id)).toEqual(['curated-pixie-role-model'])
    expect(pixieSetup.primarySuggestions[0]?.label).toContain('榜样')
    expect(pixieSetup.primarySuggestions[0]?.action.kind).toBe('custom-quick-action')
    if (pixieSetup.primarySuggestions[0]?.action.kind === 'custom-quick-action') {
      expect(
        renderCustomQuickActionPipeline(pixieSetup.primarySuggestions[0].action, {
          actorToken: '@#p1',
          values: { target: 'p2' },
          roles: [],
          locale: 'zh-CN',
        }),
      ).toBe('@#p2是@#p1的「榜样」')
    }
    const pixieSetupEn = inferAbilitySuggestionReport(getWikiRoleDef('pixie'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'en',
    })
    const pixieEnAct = pixieSetupEn.primarySuggestions[0]?.action
    expect(pixieEnAct?.kind).toBe('custom-quick-action')
    if (pixieEnAct?.kind === 'custom-quick-action') {
      expect(
        renderCustomQuickActionPipeline(pixieEnAct, {
          actorToken: '@#p1',
          values: { target: 'p2' },
          roles: [],
          locale: 'en',
        }),
      ).toBe("@#p2 is @#p1's Role Model")
    }

    const pixieN1 = inferAbilitySuggestionReport(getWikiRoleDef('pixie'), {
      phaseKind: 'night',
      phaseIndex: 1,
      actorDead: false,
    })
    expect(pixieN1.primarySuggestions.map((s) => s.id)).toContain('learn-roles')
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('pixie'), {
        phaseKind: 'night',
        phaseIndex: 2,
        actorDead: true,
      }).primarySuggestions,
    ).toHaveLength(0)
  })

  it('enforces dead-state and timing fixes for Bounty Hunter, Cannibal, Choirboy, Atheist, Banshee, Farmer, and Poppy Grower', () => {
    for (const [id, phaseKind, phaseIndex] of [
      ['bountyhunter', 'night', 2],
      ['cannibal', 'day', 2],
      ['choirboy', 'night', 2],
      ['pixie', 'night', 2],
    ] as const) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind,
          phaseIndex,
          actorDead: true,
        }).primarySuggestions,
        `${id} should fold when dead`,
      ).toHaveLength(0)
    }

    const athDeadDay = inferAbilitySuggestionReport(getWikiRoleDef('atheist'), {
      phaseKind: 'day',
      phaseIndex: 2,
      actorDead: true,
    })
    expect(athDeadDay.primarySuggestions.map((s) => s.id)).toEqual(['curated-atheist-exec-st'])
    const athAct = athDeadDay.primarySuggestions[0]!.action
    if (athAct.kind !== 'instant-snippet') throw new Error('Expected Atheist snippet')
    expect(parseVictoryOutcomeFromText(athAct.buildSnippet('@#p1'))?.winner).toBe('good')

    for (const id of ['banshee', 'farmer', 'poppygrower']) {
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 2,
          actorDead: false,
        }).primarySuggestions,
        `${id} on-death should fold while alive`,
      ).toHaveLength(0)
      expect(
        inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'night',
          phaseIndex: 2,
          actorDead: true,
        }).primarySuggestions.length,
        `${id} on-death should appear when dead`,
      ).toBeGreaterThan(0)
    }
  })

  it('updates live timeline and status patches for Bounty Hunter, Engineer, Farmer, Huntsman, Cult Leader, Cannibal, and Village Idiot', () => {
    const baseMatch = (events: Match['events']): Match => ({
      schemaVersion: 1,
      id: 'm-exp-tf',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'exp-tf',
        origin: { kind: 'townsquare-json' },
        name: '实验性镇民测试',
        roles: [
          ...expTfRoles,
          getWikiRoleDef('imp'),
          getWikiRoleDef('poisoner'),
          getWikiRoleDef('damsel'),
        ],
      },
      players: [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'bountyhunter' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'noble' },
        { id: 'p3', name: '丙', seatIndex: 2, roleId: 'imp' },
        { id: 'p4', name: '丁', seatIndex: 3, roleId: 'damsel' },
      ],
      phases: [{ id: 'n1', kind: 'night', index: 1, label: '第 1 夜' }],
      events,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    })

    // Bounty Hunter setup turns Townsfolk evil
    const bhSetup = inferAbilitySuggestionReport(getWikiRoleDef('bountyhunter'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions[0]!.action
    if (bhSetup.kind !== 'custom-quick-action') throw new Error('Expected Bounty Hunter setup')
    const bhText = renderCustomQuickActionPipeline(bhSetup, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      roles: expTfRoles,
      locale: 'zh-CN',
    })
    expect(
      derivePlayerTimeline(
        baseMatch([{ id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: bhText }]),
      ).latestPlayers.find((p) => p.id === 'p2')?.alignment,
    ).toBe('evil')

    // Farmer death passes @农夫
    const farmerAct = inferAbilitySuggestionReport(getWikiRoleDef('farmer'), {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: true,
    }).primarySuggestions[0]!.action
    if (farmerAct.kind !== 'custom-quick-action') throw new Error('Expected Farmer action')
    const farmerText = renderCustomQuickActionPipeline(farmerAct, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      roles: expTfRoles,
      locale: 'zh-CN',
    })
    expect(
      derivePlayerTimeline(
        baseMatch([{ id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: farmerText }]),
      ).latestPlayers.find((p) => p.id === 'p2')?.roleId,
    ).toBe('farmer')

    // Huntsman specific transform updates Damsel to chosen Townsfolk
    const huntAct = inferAbilitySuggestionReport(getWikiRoleDef('huntsman')).suggestions[1]!.action
    if (huntAct.kind !== 'custom-quick-action') throw new Error('Expected Huntsman action')
    const huntText = renderCustomQuickActionPipeline(huntAct, {
      actorToken: '@#p1',
      values: { target: 'p4', role: 'knight' },
      roles: [...expTfRoles, getWikiRoleDef('damsel')],
      locale: 'zh-CN',
    })
    expect(
      derivePlayerTimeline(
        baseMatch([{ id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: huntText }]),
      ).latestPlayers.find((p) => p.id === 'p4')?.roleId,
    ).toBe('knight')

    // Cult Leader alignment-aware victory order
    const clEvil = inferAbilitySuggestionReport(getWikiRoleDef('cultleader'), {
      actorAlignment: 'evil',
      phaseKind: 'day',
      phaseIndex: 2,
    }).primarySuggestions[0]!
    if (clEvil.action.kind !== 'custom-quick-action') throw new Error('Expected Cult Leader action')
    const clBranch = clEvil.action.steps![0]!
    if (clBranch.kind !== 'branch') throw new Error('Expected Cult Leader branch')
    expect(clBranch.branches.map((b) => b.id)).toEqual(['failed', 'evil-wins', 'good-wins'])

    // Cannibal poisoned & Village Idiot setup drunk status patches
    const cannibalPoison = inferAbilitySuggestionReport(getWikiRoleDef('cannibal')).suggestions[1]!.action
    if (cannibalPoison.kind !== 'custom-quick-action') throw new Error('Expected Cannibal poison action')
    expect(
      collectCustomQuickActionPipelineStatusEffects(cannibalPoison, {}, { values: {}, actorPlayerIds: ['p1'] }),
    ).toEqual([{ playerId: 'p1', statusId: 'poisoned', op: 'add' }])

    const viDrunk = inferAbilitySuggestionReport(getWikiRoleDef('villageidiot'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions[0]!.action
    if (viDrunk.kind !== 'custom-quick-action') throw new Error('Expected Village Idiot setup drunk')
    expect(
      collectCustomQuickActionPipelineStatusEffects(viDrunk, {}, { values: {}, actorPlayerIds: ['p1'] }),
    ).toEqual([{ playerId: 'p1', statusId: 'drunk', op: 'add' }])
  })
})

describe('Curated Batch 5 — Experimental Outsiders & Minions (26 roles)', () => {
  const expOmWikiRoles = WIKI_ROLE_INDEX.roles.filter(
    (r) =>
      r.edition === '实验性角色' &&
      (r.faction === 'outsider' || r.faction === 'minion'),
  )
  const expOmRoles = [
    ...expOmWikiRoles.map((r) => getWikiRoleDef(r.id)),
    getWikiRoleDef('washerwoman'),
    getWikiRoleDef('librarian'),
    getWikiRoleDef('imp'),
  ]

  function makeBatch5Match(
    phases: Match['phases'],
    events: Match['events'],
    players: Match['players'] = [
      { id: 'p1', name: '甲', seatIndex: 0, roleId: 'widow' },
      { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      { id: 'p3', name: '丙', seatIndex: 2, roleId: 'imp' },
      { id: 'p4', name: '丁', seatIndex: 3, roleId: 'librarian' },
    ],
  ): Match {
    return {
      schemaVersion: 1,
      id: 'm-exp-om',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'exp-om-test',
        origin: { kind: 'townsquare-json' },
        name: '实验性外来者与爪牙',
        roles: expOmRoles,
      },
      players,
      phases,
      events,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
  }

  it('registers all 26 Experimental Outsiders & Minions with >=1 suggestion each', () => {
    expect(expOmWikiRoles).toHaveLength(26)
    for (const r of expOmWikiRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated spec: ${r.id}`).toBeDefined()
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(r.id), { locale: 'zh-CN' })
      expect(rep.suggestions.length, `zero suggestions for ${r.id}`).toBeGreaterThan(0)
    }
  })

  it('chains Widow Grimoire view + poison into one step (user override #23) and keeps N1 inform', () => {
    const widowN1 = inferAbilitySuggestionReport(getWikiRoleDef('widow'), {
      phaseKind: 'night',
      phaseIndex: 1,
      actorDead: false,
    })
    expect(widowN1.primarySuggestions.map((s) => s.id)).toEqual([
      'curated-widow-grimoire-poison',
      'curated-widow-inform-good',
    ])
    const action = widowN1.primarySuggestions[0]!.action
    if (action.kind !== 'custom-quick-action') throw new Error('Expected Widow custom-quick-action')
    expect(action.isStatic).toBe(false)
    const informAction = widowN1.primarySuggestions[1]!.action
    if (informAction.kind !== 'custom-quick-action') {
      throw new Error('Expected Widow inform custom-quick-action')
    }
    expect(informAction.isStatic).toBe(false)
    expect(
      collectCustomQuickActionPipelineStatusEffects(action, {}, { values: { target: 'p2' } }),
    ).toEqual([{ playerId: 'p2', statusId: 'poisoned', op: 'add' }])
    expect(
      renderCustomQuickActionPipeline(action, {
        actorToken: '@#p1',
        values: { target: 'p2' },
        roles: expOmRoles,
        locale: 'zh-CN',
      }),
    ).toContain('查看了魔典并选择了@#p2，@#p2中毒了')
  })

  it('never marks curated or fallback custom-quick-action with interactive slots as static', () => {
    const mismatches: string[] = []
    for (const [roleId, spec] of CURATED_ROLE_SPECS.entries()) {
      for (const locale of ['zh-CN', 'en'] as const) {
        const list = spec.buildSuggestions({ locale }, locale)
        for (const s of list) {
          if (s.action.kind !== 'custom-quick-action') continue
          const expectedStatic = isCustomQuickActionStatic(s.action, locale)
          if (s.action.isStatic !== expectedStatic) {
            mismatches.push(`${roleId}:${locale}:${s.id}(actual=${s.action.isStatic},expected=${expectedStatic})`)
          }
        }
      }
    }
    expect(mismatches).toEqual([])

    // Homebrew fallback generated via makeCuratedActionSuggestion
    const fallbackRole = makeCustomRole(
      'custom_visitor',
      '访客',
      '每个白天，你可以私下拜访说书人以得知一条信息。',
    )
    const fallbackRep = inferAbilitySuggestionReport(fallbackRole, {
      phaseKind: 'day',
      phaseIndex: 1,
      actorDead: false,
      locale: 'zh-CN',
    })
    const visit = fallbackRep.suggestions.find((s) => s.id === 'fallback-visit-storyteller')
    expect(visit?.action.kind).toBe('custom-quick-action')
    if (visit?.action.kind === 'custom-quick-action') {
      expect(visit.action.isStatic).toBe(false)
    }
  })

  it('keeps Heretic and Politician primary during end phase while normal roles fold', () => {
    for (const id of ['heretic', 'politician']) {
      for (const actorDead of [false, true]) {
        const rep = inferAbilitySuggestionReport(getWikiRoleDef(id), {
          phaseKind: 'end',
          phaseIndex: 1,
          actorDead,
        })
        expect(rep.primarySuggestions, `${id} dead=${actorDead}`).toHaveLength(1)
      }
    }
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('zealot'), {
        phaseKind: 'end',
        phaseIndex: 1,
        actorDead: false,
      }).primarySuggestions,
    ).toHaveLength(0)
  })

  it('splits Puzzlemaster alive-only guess from persistent setup drunk marker and keeps independent once-per-game', () => {
    const pmAlive = inferAbilitySuggestionReport(getWikiRoleDef('puzzlemaster'), {
      phaseKind: 'day',
      phaseIndex: 1,
      actorDead: false,
    })
    expect(pmAlive.primarySuggestions.map((s) => s.id)).toEqual(['curated-puzzlemaster-guess'])

    const pmDead = inferAbilitySuggestionReport(getWikiRoleDef('puzzlemaster'), {
      phaseKind: 'day',
      phaseIndex: 1,
      actorDead: true,
    })
    expect(pmDead.primarySuggestions).toHaveLength(0)
    expect(
      pmDead.secondarySuggestions.find((s) => s.id === 'curated-puzzlemaster-guess')?.relevanceReason,
    ).toBe('玩家已死亡')

    const pmSetup = inferAbilitySuggestionReport(getWikiRoleDef('puzzlemaster'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      actorDead: true,
    })
    expect(pmSetup.primarySuggestions.map((s) => s.id)).toEqual(['curated-puzzlemaster-setup'])
    const setupAction = pmSetup.primarySuggestions[0]!.action
    if (setupAction.kind !== 'custom-quick-action') throw new Error('Expected Puzzlemaster setup')
    expect(
      collectCustomQuickActionPipelineStatusEffects(setupAction, {}, { values: { target: 'p2' } }),
    ).toEqual([{ playerId: 'p2', statusId: 'drunk', op: 'add' }])

    // Independent once-per-game flags
    expect(inferAbilitySuggestionReport(getWikiRoleDef('psychopath')).mechanics?.oncePerGame).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('wraith')).mechanics?.oncePerGame).toBe(false)
    const damselN1 = inferAbilitySuggestionReport(getWikiRoleDef('damsel'), {
      phaseKind: 'night',
      phaseIndex: 1,
      usedCustomQuickActionIds: new Set(['curated-damsel-n1']),
    })
    expect(damselN1.secondarySuggestions.find((s) => s.id === 'curated-damsel-guess')?.relevanceReason).not.toBe('限次已用')
  })

  it('syncs Summoner, Boffin, Marionette, Mezepheles, Harpy, Xaan, Organ Grinder, Boomdandy, Psychopath, and Vizier with timeline & status engines', () => {
    // Summoner N3: roleId + evil alignment
    const sumAction = inferAbilitySuggestionReport(getWikiRoleDef('summoner'), {
      phaseKind: 'night',
      phaseIndex: 3,
    }).primarySuggestions[0]!.action
    if (sumAction.kind !== 'custom-quick-action') throw new Error('Expected Summoner create demon')
    const sumText = renderCustomQuickActionPipeline(sumAction, {
      actorToken: '@#p1',
      values: { target: 'p2', role: 'imp' },
      roles: expOmRoles,
      locale: 'zh-CN',
    })
    const sumTl = derivePlayerTimeline(
      makeBatch5Match(
        [{ id: 'n3', kind: 'night', index: 3, label: '第 3 夜' }],
        [{ id: 'e1', typeId: 'custom', phaseId: 'n3', at: '2026-12-22T00:00:00.000Z', payload: {}, text: sumText }],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'summoner' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      ),
    )
    expect(sumTl.latestPlayers.find((p) => p.id === 'p2')?.roleId).toBe('imp')
    expect(sumTl.latestPlayers.find((p) => p.id === 'p2')?.alignment).toBe('evil')

    // Boffin (zh & en): Demon gains ability
    for (const loc of ['zh-CN', 'en'] as const) {
      const boffinAction = inferAbilitySuggestionReport(getWikiRoleDef('boffin'), {
        phaseKind: 'night',
        phaseIndex: 1,
        locale: loc,
      }).primarySuggestions[0]!.action
      if (boffinAction.kind !== 'custom-quick-action') throw new Error('Expected Boffin')
      const boffinText = renderCustomQuickActionPipeline(boffinAction, {
        actorToken: '@#p1',
        values: { target: 'p3', role: 'washerwoman' },
        roles: expOmRoles,
        locale: loc,
      })
      const tl = derivePlayerTimeline(
        makeBatch5Match(
          [{ id: 'n1', kind: 'night', index: 1, label: 'N1' }],
          [{ id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: boffinText }],
          [
            { id: 'p1', name: '甲', seatIndex: 0, roleId: 'boffin' },
            { id: 'p3', name: '丙', seatIndex: 2, roleId: 'imp' },
          ],
        ),
      )
      expect(
        tl.latestPlayers.find((p) => p.id === 'p3')?.gainedAbilities?.some((g) => g.kind === 'role' && g.roleId === 'washerwoman'),
        `boffin ${loc}`,
      ).toBe(true)
    }

    // Marionette (zh & en): cognitiveOverrideRoleId
    for (const loc of ['zh-CN', 'en'] as const) {
      const marAction = inferAbilitySuggestionReport(getWikiRoleDef('marionette'), {
        phaseKind: 'setup',
        phaseIndex: 0,
        locale: loc,
      }).primarySuggestions[0]!.action
      if (marAction.kind !== 'custom-quick-action') throw new Error('Expected Marionette')
      const marText = renderCustomQuickActionPipeline(marAction, {
        actorToken: '@#p1',
        values: { role: 'librarian' },
        roles: expOmRoles,
        locale: loc,
      })
      const tl = derivePlayerTimeline(
        makeBatch5Match(
          [{ id: 's0', kind: 'setup', index: 0, label: 'Setup' }],
          [{ id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text: marText }],
          [{ id: 'p1', name: '甲', seatIndex: 0, roleId: 'librarian' }],
        ),
      )
      expect(tl.latestPlayers.find((p) => p.id === 'p1')?.roleId, `marionette perceived role ${loc}`).toBe('librarian')
      expect(
        tl.latestPlayers.find((p) => p.id === 'p1')?.cognitiveOverrideRoleId,
        `marionette true override ${loc}`,
      ).toBe('marionette')
    }

    // Mezepheles: target turns evil & actor loses own ability
    const mezAction = inferAbilitySuggestionReport(getWikiRoleDef('mezepheles'), {
      phaseKind: 'night',
      phaseIndex: 2,
    }).primarySuggestions[0]!.action
    if (mezAction.kind !== 'custom-quick-action') throw new Error('Expected Mezepheles turn')
    const mezText = renderCustomQuickActionPipeline(mezAction, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      roles: expOmRoles,
      locale: 'zh-CN',
    })
    const mezTl = derivePlayerTimeline(
      makeBatch5Match(
        [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
        [{ id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:00:00.000Z', payload: {}, text: mezText }],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'mezepheles' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      ),
    )
    expect(mezTl.latestPlayers.find((p) => p.id === 'p2')?.alignment).toBe('evil')
    expect(mezTl.latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)

    // Harpy: only target:1 becomes mad, never target:2
    const harpyAction = inferAbilitySuggestionReport(getWikiRoleDef('harpy'), {
      phaseKind: 'night',
      phaseIndex: 1,
    }).primarySuggestions[0]!.action
    if (harpyAction.kind !== 'custom-quick-action') throw new Error('Expected Harpy')
    expect(
      collectCustomQuickActionPipelineStatusEffects(harpyAction, {}, { values: { 'target:1': 'p2', 'target:2': 'p4' } }),
    ).toEqual([{ playerId: 'p2', statusId: 'mad', op: 'add' }])

    // Xaan (zh & en): poisons all Townsfolk then clears at dusk
    for (const loc of ['zh-CN', 'en'] as const) {
      const xaanNight = inferAbilitySuggestionReport(getWikiRoleDef('xaan'), {
        phaseKind: 'night',
        phaseIndex: 2,
        locale: loc,
      }).primarySuggestions[0]!.action
      const xaanDay = inferAbilitySuggestionReport(getWikiRoleDef('xaan'), {
        phaseKind: 'day',
        phaseIndex: 2,
        locale: loc,
      }).primarySuggestions[0]!.action
      if (xaanNight.kind !== 'custom-quick-action' || xaanDay.kind !== 'custom-quick-action') {
        throw new Error('Expected Xaan actions')
      }
      const pText = renderCustomQuickActionPipeline(xaanNight, { actorToken: '@#p1', values: {}, roles: expOmRoles, locale: loc })
      const cText = renderCustomQuickActionPipeline(xaanDay, { actorToken: '@#p1', values: {}, roles: expOmRoles, locale: loc })
      const xaanMatch1 = makeBatch5Match(
        [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
        [{ id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:00:00.000Z', payload: {}, text: pText }],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'xaan' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
          { id: 'p4', name: '丁', seatIndex: 3, roleId: 'librarian' },
        ],
      )
      const st1 = deriveLivePlayerStatuses(xaanMatch1)
      expect(st1.byPlayerId.get('p2')?.conditions, `xaan poison p2 ${loc}`).toContain('poisoned')
      expect(st1.byPlayerId.get('p4')?.conditions, `xaan poison p4 ${loc}`).toContain('poisoned')

      const xaanMatch2 = makeBatch5Match(
        [
          { id: 'n2', kind: 'night', index: 2, label: 'N2' },
          { id: 'd2', kind: 'day', index: 2, label: 'D2' },
        ],
        [
          { id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:00:00.000Z', payload: {}, text: pText },
          { id: 'e2', typeId: 'custom', phaseId: 'd2', at: '2026-12-22T00:01:00.000Z', payload: {}, text: cText },
        ],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'xaan' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
          { id: 'p4', name: '丁', seatIndex: 3, roleId: 'librarian' },
        ],
      )
      const st2 = deriveLivePlayerStatuses(xaanMatch2)
      expect(st2.byPlayerId.get('p2')?.conditions, `xaan clear p2 ${loc}`).not.toContain('poisoned')
      expect(st2.byPlayerId.get('p4')?.conditions, `xaan clear p4 ${loc}`).not.toContain('poisoned')
    }

    // Organ Grinder: drunk then sober clears self-drunk
    const ogN = inferAbilitySuggestionReport(getWikiRoleDef('organgrinder'), {
      phaseKind: 'night',
      phaseIndex: 1,
    }).primarySuggestions
    const ogDrunk = ogN.find((s) => s.id === 'curated-organgrinder-drunk')!.action
    const ogSober = ogN.find((s) => s.id === 'curated-organgrinder-sober')!.action
    if (ogDrunk.kind !== 'custom-quick-action' || ogSober.kind !== 'custom-quick-action') {
      throw new Error('Expected Organ Grinder')
    }
    const ogText1 = renderCustomQuickActionPipeline(ogDrunk, { actorToken: '@#p1', values: {}, roles: expOmRoles, locale: 'zh-CN' })
    const ogText2 = renderCustomQuickActionPipeline(ogSober, { actorToken: '@#p1', values: {}, roles: expOmRoles, locale: 'zh-CN' })
    const ogSt = deriveLivePlayerStatuses(
      makeBatch5Match(
        [
          { id: 'n1', kind: 'night', index: 1, label: 'N1' },
          { id: 'n2', kind: 'night', index: 2, label: 'N2' },
        ],
        [
          { id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: ogText1 },
          { id: 'e2', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:01:00.000Z', payload: {}, text: ogText2 },
        ],
        [{ id: 'p1', name: '甲', seatIndex: 0, roleId: 'organgrinder' }],
      ),
    )
    expect(ogSt.byPlayerId.get('p1')?.conditions).not.toContain('drunk')

    // Boomdandy: multi-select players + Step 2 target all get dead patch
    const boomAction = inferAbilitySuggestionReport(getWikiRoleDef('boomdandy'), {
      phaseKind: 'day',
      phaseIndex: 2,
    }).primarySuggestions[0]!.action
    if (boomAction.kind !== 'custom-quick-action') throw new Error('Expected Boomdandy')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        boomAction,
        {},
        { values: { players: ['p2', 'p4'], target: 'p3' } },
      ),
    ).toEqual([
      { playerId: 'p2', statusId: 'dead', op: 'add' },
      { playerId: 'p4', statusId: 'dead', op: 'add' },
      { playerId: 'p3', statusId: 'dead', op: 'add' },
    ])

    // Psychopath roshambo win/tie and Vizier daytime immunity/survived-execution do NOT mark dead; Vizier executed-dies matches findRecentExecutedPlayerId
    const psyRoshambo = inferAbilitySuggestionReport(getWikiRoleDef('psychopath'), {
      phaseKind: 'day',
      phaseIndex: 1,
    }).primarySuggestions.find((s) => s.id === 'curated-psychopath-roshambo')!.action
    if (psyRoshambo.kind !== 'custom-quick-action') throw new Error('Expected Psychopath roshambo')
    const psySurviveText = renderCustomQuickActionPipeline(psyRoshambo, {
      actorToken: '@#p1',
      values: {},
      branchPicks: { 'psychopath-roshambo-result': ['win-or-tie'] },
      roles: expOmRoles,
      locale: 'zh-CN',
    })
    expect(psySurviveText).not.toContain('白天结束')
    const vizDay = inferAbilitySuggestionReport(getWikiRoleDef('vizier'), {
      phaseKind: 'day',
      phaseIndex: 1,
    }).primarySuggestions
    const vizImmune = vizDay.find((s) => s.id === 'curated-vizier-immune')!.action
    const vizExec = vizDay.find((s) => s.id === 'curated-vizier-execute')!.action
    if (vizImmune.kind !== 'custom-quick-action' || vizExec.kind !== 'custom-quick-action') {
      throw new Error('Expected Vizier')
    }
    const vizImmText = renderCustomQuickActionPipeline(vizImmune, { actorToken: '@#p1', values: {}, roles: expOmRoles, locale: 'zh-CN' })
    const vizExecText = renderCustomQuickActionPipeline(vizExec, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'vizier-exec-outcome': ['executed-dies'] },
      roles: expOmRoles,
      locale: 'zh-CN',
    })
    const vizSurvText = renderCustomQuickActionPipeline(vizExec, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'vizier-exec-outcome': ['executed-survived'] },
      roles: expOmRoles,
      locale: 'zh-CN',
    })
    const immMatch = makeBatch5Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [
        { id: 'e1', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: psySurviveText },
        { id: 'e2', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:01:00.000Z', payload: {}, text: vizImmText },
        { id: 'e3', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:02:00.000Z', payload: {}, text: vizExecText },
      ],
    )
    expect(deriveLivePlayerStatuses(immMatch).byPlayerId.get('p1')?.dead).toBe(false)
    expect(findRecentExecutedPlayerId(immMatch, 'd1')).toBe('p2')
    const vizSurvMatch = makeBatch5Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: vizSurvText }],
    )
    expect(deriveLivePlayerStatuses(vizSurvMatch).byPlayerId.get('p2')?.dead).toBe(false)
    expect(findRecentExecutedPlayerId(vizSurvMatch, 'd1')).toBeUndefined()

    // Alignment-rigorous branch ordering for Damsel, Goblin, and Politician
    const damselEvil = inferAbilitySuggestionReport(getWikiRoleDef('damsel'), {
      phaseKind: 'day',
      phaseIndex: 1,
      actorAlignment: 'evil',
    }).primarySuggestions[0]!.action
    const goblinGood = inferAbilitySuggestionReport(getWikiRoleDef('goblin'), {
      phaseKind: 'day',
      phaseIndex: 1,
      actorAlignment: 'good',
    }).primarySuggestions.find((s) => s.id === 'curated-goblin-executed')!.action
    const polEvil = inferAbilitySuggestionReport(getWikiRoleDef('politician'), {
      phaseKind: 'end',
      phaseIndex: 1,
      actorAlignment: 'evil',
    }).primarySuggestions[0]!.action
    if (
      damselEvil.kind !== 'custom-quick-action' ||
      goblinGood.kind !== 'custom-quick-action' ||
      polEvil.kind !== 'custom-quick-action'
    ) {
      throw new Error('Expected custom quick actions')
    }
    const damselStep2 = damselEvil.steps?.[1]
    const goblinStep1 = goblinGood.steps?.[0]
    const polStep1 = polEvil.steps?.[0]
    if (damselStep2?.kind === 'branch') {
      expect(damselStep2.branches[1]?.id).toBe('guess-right-evil-loses')
      expect(damselStep2.branches[1]?.template).not.toContain('获胜')
    }
    if (goblinStep1?.kind === 'branch') {
      expect(goblinStep1.branches[0]?.id).toBe('good-wins')
    }
    if (polStep1?.kind === 'branch') {
      expect(polStep1.branches[0]?.id).toBe('turn-good-win')
    }
  })
})

describe('Curated Batch 6 — Experimental Demons, Travelers & Qutler (29 roles)', () => {
  const batch6WikiRoles = WIKI_ROLE_INDEX.roles.filter(
    (r) =>
      (r.edition === '实验性角色' && r.faction === 'demon') ||
      r.edition === '角色列表' ||
      r.edition === '按牛涌动',
  )
  const batch6Roles = [
    ...batch6WikiRoles.map((r) => getWikiRoleDef(r.id)),
    getWikiRoleDef('washerwoman'),
    getWikiRoleDef('librarian'),
    getWikiRoleDef('poisoner'),
    getWikiRoleDef('spy'),
  ]

  function makeBatch6Match(
    phases: Match['phases'],
    events: Match['events'],
    players: Match['players'],
  ): Match {
    return {
      schemaVersion: 1,
      id: 'm-batch6',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 'batch6-test',
        origin: { kind: 'townsquare-json' },
        name: '第6批测试',
        roles: batch6Roles,
      },
      players,
      phases,
      events,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
  }

  it('registers all 29 Experimental Demons, Travelers & Qutler with >=1 suggestion each', () => {
    expect(batch6WikiRoles).toHaveLength(29)
    for (const r of batch6WikiRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated spec: ${r.id}`).toBeDefined()
      const rep = inferAbilitySuggestionReport(getWikiRoleDef(r.id), { locale: 'zh-CN' })
      expect(rep.suggestions.length, `zero suggestions for ${r.id}`).toBeGreaterThan(0)
    }
  })

  it('applies user overrides for Leviathan (#4), Lil Monsta (#5), Lleech (#6), Riot (#9), and Gangster (#20)', () => {
    const levExec = inferAbilitySuggestionReport(getWikiRoleDef('leviathan'), {
      phaseKind: 'day',
      phaseIndex: 1,
    }).primarySuggestions.find((s) => s.id === 'curated-leviathan-good-executed')!.action
    if (levExec.kind !== 'custom-quick-action') throw new Error('Expected Leviathan exec')
    const levFirst = renderCustomQuickActionPipeline(levExec, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'leviathan-exec-count': ['first-good'] },
      roles: batch6Roles,
      locale: 'zh-CN',
    })
    expect(levFirst).not.toContain('游戏继续')

    const lmSetupRep = inferAbilitySuggestionReport(getWikiRoleDef('lilmonsta'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'zh-CN',
    })
    const lmSetup = lmSetupRep.primarySuggestions[0]!
    expect(lmSetup.id).toBe('curated-lilmonsta-setup')
    if (lmSetup.action.kind !== 'custom-quick-action') throw new Error('Expected Lil Monsta setup')
    expect(lmSetup.action.isStatic).toBe(true)
    expect(lmSetup.action.template).toBe('@小怪宝在场（+1 爪牙，首夜跳过爪牙信息与恶魔信息环节）')

    const lmSetupEn = inferAbilitySuggestionReport(getWikiRoleDef('lilmonsta'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'en',
    }).primarySuggestions[0]!
    if (lmSetupEn.action.kind !== 'custom-quick-action') throw new Error('Expected Lil Monsta setup en')
    expect(lmSetupEn.action.template).toContain('skip Minion & Demon info')
    expect(lmSetupEn.action.template).not.toMatch(/[\u4e00-\u9fff]/)

    const lmN1 = inferAbilitySuggestionReport(getWikiRoleDef('lilmonsta'), {
      phaseKind: 'night',
      phaseIndex: 1,
      locale: 'zh-CN',
    })
    expect(lmN1.primarySuggestions.map((s) => s.id)).toContain('curated-lilmonsta-babysit')
    expect(lmN1.primarySuggestions.map((s) => s.id)).toContain('curated-lilmonsta-skip-info')
    const lmSkip = lmN1.primarySuggestions.find((s) => s.id === 'curated-lilmonsta-skip-info')!
    if (lmSkip.action.kind !== 'custom-quick-action') throw new Error('Expected Lil Monsta skip info')
    expect(lmSkip.action.isStatic).toBe(true)
    expect(lmSkip.action.template).toBe('首夜因@小怪宝在场，跳过爪牙信息与恶魔信息环节')

    const lmSkipEn = inferAbilitySuggestionReport(getWikiRoleDef('lilmonsta'), {
      phaseKind: 'night',
      phaseIndex: 1,
      locale: 'en',
    }).primarySuggestions.find((s) => s.id === 'curated-lilmonsta-skip-info')!
    if (lmSkipEn.action.kind !== 'custom-quick-action') throw new Error('Expected Lil Monsta skip info en')
    expect(lmSkipEn.action.template).toContain('Minion info and Demon info are skipped')
    expect(lmSkipEn.action.template).not.toMatch(/[\u4e00-\u9fff]/)

    const lmN2 = inferAbilitySuggestionReport(getWikiRoleDef('lilmonsta'), {
      phaseKind: 'night',
      phaseIndex: 2,
      locale: 'zh-CN',
    })
    expect(lmN2.primarySuggestions.map((s) => s.id)).not.toContain('curated-lilmonsta-skip-info')
    expect(lmN2.secondarySuggestions.map((s) => s.id)).toContain('curated-lilmonsta-skip-info')

    const lleechHost = inferAbilitySuggestionReport(getWikiRoleDef('lleech'), {
      phaseKind: 'day',
      phaseIndex: 1,
    }).primarySuggestions[0]!.action
    if (lleechHost.kind !== 'custom-quick-action') throw new Error('Expected Lleech host rule')
    const lleechHostDied = renderCustomQuickActionPipeline(lleechHost, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'lleech-host-outcome': ['host-died-lleech-dies'] },
      roles: batch6Roles,
      locale: 'zh-CN',
    })
    expect(lleechHostDied).toContain('立即死亡')
    expect(lleechHostDied).not.toContain('获胜')

    const riot = inferAbilitySuggestionReport(getWikiRoleDef('riot'))
    expect(riot.suggestions.map((s) => s.id)).toEqual([
      'curated-riot-nominate-kill',
      'curated-riot-turn-minions',
    ])
    const riotNom = riot.suggestions[0]!.action
    if (riotNom.kind !== 'custom-quick-action') throw new Error('Expected Riot nominate kill')
    expect(riotNom.template).not.toContain('获胜')

    expect(inferAbilitySuggestionReport(getWikiRoleDef('gangster')).mechanics?.oncePerGame).toBe(false)
  })

  it('syncs Al-Hadikhia, Kazali, Lord of Typhon, Riot, Barista, Bone Collector, Harlot, Scapegoat, and Judge engines', () => {
    // Al-Hadikhia: 5-step revive + all-live all-die
    const alh = inferAbilitySuggestionReport(getWikiRoleDef('alhadikhia'), {
      phaseKind: 'night',
      phaseIndex: 2,
    }).primarySuggestions[0]!.action
    if (alh.kind !== 'custom-quick-action') throw new Error('Expected Al-Hadikhia')
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        alh,
        {
          'alh-p1': ['live'],
          'alh-p2': ['live'],
          'alh-p3': ['live'],
          'alh-all-live': ['all-live-die'],
        },
        { values: { 'target:1': 'p2', 'target:2': 'p3', 'target:3': 'p4' } },
      ),
    ).toEqual([
      { playerId: 'p2', statusId: 'alive', op: 'add' },
      { playerId: 'p3', statusId: 'alive', op: 'add' },
      { playerId: 'p4', statusId: 'alive', op: 'add' },
      { playerId: 'p2', statusId: 'dead', op: 'add' },
      { playerId: 'p3', statusId: 'dead', op: 'add' },
      { playerId: 'p4', statusId: 'dead', op: 'add' },
    ])

    // Kazali & Lord of Typhon N1 role + evil alignment
    for (const [id, pickKey, pickVal, roleVal] of [
      ['kazali', 'kazali-minion-count', 'minions-1', 'poisoner'],
      ['lordoftyphon', 'typhon-minion-count', 'neighbors-1', 'spy'],
    ] as const) {
      const act = inferAbilitySuggestionReport(getWikiRoleDef(id), {
        phaseKind: 'night',
        phaseIndex: 1,
      }).primarySuggestions[0]!.action
      if (act.kind !== 'custom-quick-action') throw new Error(`Expected ${id}`)
      const txt = renderCustomQuickActionPipeline(act, {
        actorToken: '@#p1',
        values: { 'target:1': 'p2', 'role:1': roleVal },
        branchPicks: { [pickKey]: [pickVal] },
        roles: batch6Roles,
        locale: 'zh-CN',
      })
      const tl = derivePlayerTimeline(
        makeBatch6Match(
          [{ id: 'n1', kind: 'night', index: 1, label: 'N1' }],
          [{ id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: txt }],
          [
            { id: 'p1', name: '甲', seatIndex: 0, roleId: id },
            { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
          ],
        ),
      )
      expect(tl.latestPlayers.find((p) => p.id === 'p2')?.roleId, id).toBe(roleVal)
      expect(tl.latestPlayers.find((p) => p.id === 'p2')?.alignment, id).toBe('evil')
    }

    // Riot group transform (zh & en)
    for (const loc of ['zh-CN', 'en'] as const) {
      const riotTurn = inferAbilitySuggestionReport(getWikiRoleDef('riot'), {
        phaseKind: 'day',
        phaseIndex: 3,
        locale: loc,
      }).primarySuggestions.find((s) => s.id === 'curated-riot-turn-minions')!.action
      if (riotTurn.kind !== 'custom-quick-action') throw new Error('Expected Riot turn')
      const txt = renderCustomQuickActionPipeline(riotTurn, {
        actorToken: '@#p1',
        values: {},
        branchPicks: { 'riot-turn-mode': ['all-minions'] },
        roles: batch6Roles,
        locale: loc,
      })
      const tl = derivePlayerTimeline(
        makeBatch6Match(
          [{ id: 'd3', kind: 'day', index: 3, label: 'D3' }],
          [{ id: 'e1', typeId: 'custom', phaseId: 'd3', at: '2026-12-22T00:00:00.000Z', payload: {}, text: txt }],
          [
            { id: 'p1', name: '甲', seatIndex: 0, roleId: 'riot' },
            { id: 'p2', name: '乙', seatIndex: 1, roleId: 'poisoner' },
          ],
        ),
      )
      expect(tl.latestPlayers.find((p) => p.id === 'p2')?.roleId, `riot ${loc}`).toBe('riot')
    }

    // Barista (zh & en): clears both drunk and poisoned
    for (const loc of ['zh-CN', 'en'] as const) {
      const barista = inferAbilitySuggestionReport(getWikiRoleDef('barista'), {
        phaseKind: 'night',
        phaseIndex: 1,
        locale: loc,
      }).primarySuggestions[0]!.action
      if (barista.kind !== 'custom-quick-action') throw new Error('Expected Barista')
      const clearText = renderCustomQuickActionPipeline(barista, {
        actorToken: '@#p1',
        values: { target: 'p2' },
        branchPicks: { 'barista-choice': ['sober-healthy'] },
        roles: batch6Roles,
        locale: loc,
      })
      const m = makeBatch6Match(
        [{ id: 'n1', kind: 'night', index: 1, label: 'N1' }],
        [
          {
            id: 'e0',
            typeId: 'custom',
            phaseId: 'n1',
            at: '2026-12-22T00:00:00.000Z',
            payload: {},
            text: '@#p2醉酒了，@#p2中毒了',
          },
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: 'n1',
            at: '2026-12-22T00:01:00.000Z',
            payload: {},
            text: clearText,
          },
        ],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'barista' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      )
      const conds = deriveLivePlayerStatuses(m).byPlayerId.get('p2')?.conditions ?? []
      expect(conds, `barista drunk ${loc}`).not.toContain('drunk')
      expect(conds, `barista poisoned ${loc}`).not.toContain('poisoned')
    }

    // Bone Collector: target restores own ability, actor loses own ability
    const bc = inferAbilitySuggestionReport(getWikiRoleDef('bonecollector'), {
      phaseKind: 'night',
      phaseIndex: 2,
    }).primarySuggestions[0]!.action
    if (bc.kind !== 'custom-quick-action') throw new Error('Expected Bone Collector')
    const bcText = renderCustomQuickActionPipeline(bc, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      roles: batch6Roles,
      locale: 'zh-CN',
    })
    const bcTl = derivePlayerTimeline(
      makeBatch6Match(
        [
          { id: 'd1', kind: 'day', index: 1, label: 'D1' },
          { id: 'n2', kind: 'night', index: 2, label: 'N2' },
        ],
        [
          { id: 'e0', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: '@#p2失去了自身能力' },
          { id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:01:00.000Z', payload: {}, text: bcText },
        ],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'bonecollector' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      ),
    )
    expect(bcTl.latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)
    expect(bcTl.latestPlayers.find((p) => p.id === 'p2')?.lostOwnAbility).toBeFalsy()

    // Harlot (zh & en): both die
    for (const loc of ['zh-CN', 'en'] as const) {
      const harlotDie = inferAbilitySuggestionReport(getWikiRoleDef('harlot'), {
        phaseKind: 'night',
        phaseIndex: 2,
        locale: loc,
      }).primarySuggestions.find((s) => s.id === 'curated-harlot-both-die')!.action
      if (harlotDie.kind !== 'custom-quick-action') throw new Error('Expected Harlot both die')
      const txt = renderCustomQuickActionPipeline(harlotDie, {
        actorToken: '@#p1',
        values: { target: 'p2' },
        roles: batch6Roles,
        locale: loc,
      })
      const st = deriveLivePlayerStatuses(
        makeBatch6Match(
          [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
          [{ id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:00:00.000Z', payload: {}, text: txt }],
          [
            { id: 'p1', name: '甲', seatIndex: 0, roleId: 'harlot' },
            { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
          ],
        ),
      )
      expect(st.byPlayerId.get('p1')?.dead, `harlot p1 ${loc}`).toBe(true)
      expect(st.byPlayerId.get('p2')?.dead, `harlot p2 ${loc}`).toBe(true)
    }

    // Scapegoat (zh & en): substitute death marks ONLY actor dead, not saved target
    for (const loc of ['zh-CN', 'en'] as const) {
      const sg = inferAbilitySuggestionReport(getWikiRoleDef('scapegoat'), {
        phaseKind: 'day',
        phaseIndex: 1,
        locale: loc,
      }).primarySuggestions[0]!.action
      if (sg.kind !== 'custom-quick-action') throw new Error('Expected Scapegoat')
      const txt = renderCustomQuickActionPipeline(sg, {
        actorToken: '@#p1',
        values: { target: 'p2' },
        roles: batch6Roles,
        locale: loc,
      })
      const st = deriveLivePlayerStatuses(
        makeBatch6Match(
          [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
          [{ id: 'e1', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: txt }],
          [
            { id: 'p1', name: '甲', seatIndex: 0, roleId: 'scapegoat' },
            { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
          ],
        ),
      )
      expect(st.byPlayerId.get('p1')?.dead, `scapegoat p1 ${loc}`).toBe(true)
      expect(st.byPlayerId.get('p2')?.dead, `scapegoat p2 ${loc}`).toBe(false)
    }

    // Judge: primary during day when alive; 3 branches including survived execution
    const judgeDay = inferAbilitySuggestionReport(getWikiRoleDef('judge'), {
      phaseKind: 'day',
      phaseIndex: 1,
      actorDead: false,
    })
    expect(judgeDay.primarySuggestions.map((s) => s.id)).toEqual(['curated-judge-ruling'])
    const judgeAction = judgeDay.primarySuggestions[0]!.action
    if (judgeAction.kind !== 'custom-quick-action') throw new Error('Expected Judge')
    const judgeStep = judgeAction.steps![0]!
    if (judgeStep.kind !== 'branch') throw new Error('Expected Judge branch')
    expect(judgeStep.branches.map((b) => b.id)).toEqual([
      'force-exec-dies',
      'force-exec-survived',
      'fail-vote',
    ])
    const judgeSurvText = renderCustomQuickActionPipeline(judgeAction, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'judge-ruling-outcome': ['force-exec-survived'] },
      roles: batch6Roles,
      locale: 'zh-CN',
    })
    const judgeSurvMatch = makeBatch6Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: judgeSurvText }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'judge' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    expect(deriveLivePlayerStatuses(judgeSurvMatch).byPlayerId.get('p2')?.dead).toBe(false)
    expect(findRecentExecutedPlayerId(judgeSurvMatch, 'd1')).toBeUndefined()
    expect(derivePlayerTimeline(judgeSurvMatch).latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)
    expect(
      collectCustomQuickActionPipelineStatusEffects(
        judgeAction,
        { 'judge-ruling-outcome': ['force-exec-survived'] },
        { values: { target: 'p2' } },
      ),
    ).toEqual([])
  })
})

describe('Curated Batch 7: Huadeng Chushang (26 official roles + 2 revised variants)', () => {
  const huadengIds = [
    'banxian', 'bianlianshi', 'dagengren', 'dianxiaoer', 'geling', 'heshang', 'jinyiwei',
    'langzhong', 'qintianjian', 'wudaozhe', 'xionghaizi', 'xizi', 'yinyangshi',
    'nichen', 'shaxing', 'shijie', 'shusheng',
    'ganshiren', 'humeiniang', 'jinweijun', 'yangguren',
    'hundun', 'qiongqi', 'taotie', 'taowu',
    'jiaohuazi',
  ] as const

  const batch7Roles: RoleDef[] = [
    ...huadengIds.map((id) => getWikiRoleDef(id)),
    { id: 'xizigai', name: '戏子（改）', faction: 'townsfolk', source: 'script-json' },
    { id: 'jinweijungai', name: '禁卫军（改）', faction: 'minion', source: 'script-json' },
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'script-json' },
    { id: 'librarian', name: '图书管理员', faction: 'townsfolk', source: 'script-json' },
    { id: 'butler', name: '管家', faction: 'outsider', source: 'script-json' },
    { id: 'imp', name: '小恶魔', faction: 'demon', source: 'script-json' },
    { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'script-json' },
  ]

  function makeBatch7Match(
    phases: Match['phases'],
    events: Match['events'],
    players: Match['players'],
  ): Match {
    return {
      schemaVersion: 1,
      id: 'm-batch7',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 's-b7',
        name: 'Batch 7',
        origin: { kind: 'townsquare-json' },
        roles: batch7Roles,
      },
      players,
      phases,
      events,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
  }

  it('registers all 26 Huadeng roles plus xizigai and jinweijungai variants', () => {
    for (const id of [...huadengIds, 'xizigai', 'jinweijungai']) {
      expect(lookupCuratedRoleSpec(id), `missing curated spec: ${id}`).toBeDefined()
    }
    const hdRoles = WIKI_ROLE_INDEX.roles.filter((r) => r.edition === '华灯初上')
    expect(hdRoles).toHaveLength(26)
    for (const r of hdRoles) {
      expect(lookupCuratedRoleSpec(r.id), `missing edition role: ${r.id}`).toBeDefined()
    }
  })

  it('aligns Dianxiaoer setup drunk strictly to target2 and allows evil targets (e.g. Vortox)', () => {
    const setupRep = inferAbilitySuggestionReport(getWikiRoleDef('dianxiaoer'), {
      phaseKind: 'setup',
      phaseIndex: 0,
    })
    expect(setupRep.primarySuggestions[0]?.id).toBe('curated-dianxiaoer-setup')
    const act = setupRep.primarySuggestions[0]!.action
    if (act.kind !== 'custom-quick-action') throw new Error('Expected custom action')
    const text = renderCustomQuickActionPipeline(act, {
      actorToken: '@#p1',
      values: { 'target:1': 'p2', 'target:2': 'p3' },
      branchPicks: { 'dianxiaoer-setup-drunk-apply': ['apply-drunk'] },
      roles: batch7Roles,
      locale: 'zh-CN',
    })
    expect(text).toContain('@#p2是@#p1的「熟客」，@#p3是@#p1的「醉酒」')
    expect(text).not.toContain('将「熟客」标记放于')
    expect(text).toContain('@#p3醉酒了')
    const match = makeBatch7Match(
      [{ id: 's0', kind: 'setup', index: 0, label: 'Setup' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'dianxiaoer' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        { id: 'p3', name: '丙', seatIndex: 2, roleId: 'imp' },
      ],
    )
    const st = deriveLivePlayerStatuses(match)
    expect(st.byPlayerId.get('p1')?.conditions).toEqual([])
    expect(st.byPlayerId.get('p2')?.conditions).toEqual([])
    expect(st.byPlayerId.get('p3')?.conditions).toEqual(['drunk'])
    const effects = collectCustomQuickActionPipelineStatusEffects(
      act,
      { 'dianxiaoer-setup-drunk-apply': ['apply-drunk'] },
      { values: { 'target:1': 'p2', 'target:2': 'p3' } },
    )
    expect(effects).toEqual([{ playerId: 'p3', statusId: 'drunk', op: 'add' }])

    // Impaired branch leaves all 3 players sober
    const impairedText = renderCustomQuickActionPipeline(act, {
      actorToken: '@#p1',
      values: { 'target:1': 'p2', 'target:2': 'p3' },
      branchPicks: { 'dianxiaoer-setup-drunk-apply': ['actor-impaired'] },
      roles: batch7Roles,
      locale: 'zh-CN',
    })
    const impairedMatch = makeBatch7Match(
      [{ id: 's0', kind: 'setup', index: 0, label: 'Setup' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text: impairedText }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'dianxiaoer' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        { id: 'p3', name: '丙', seatIndex: 2, roleId: 'imp' },
      ],
    )
    const impairedSt = deriveLivePlayerStatuses(impairedMatch)
    expect(impairedSt.byPlayerId.get('p1')?.conditions).toEqual([])
    expect(impairedSt.byPlayerId.get('p2')?.conditions).toEqual([])
    expect(impairedSt.byPlayerId.get('p3')?.conditions).toEqual([])

    // EN phrasing
    const setupRepEn = inferAbilitySuggestionReport(getWikiRoleDef('dianxiaoer'), {
      phaseKind: 'setup',
      phaseIndex: 0,
      locale: 'en',
    })
    const actEn = setupRepEn.primarySuggestions[0]!.action
    if (actEn.kind !== 'custom-quick-action') throw new Error('Expected custom action EN')
    const textEn = renderCustomQuickActionPipeline(actEn, {
      actorToken: '@#p1',
      values: { 'target:1': 'p2', 'target:2': 'p3' },
      branchPicks: { 'dianxiaoer-setup-drunk-apply': ['apply-drunk'] },
      roles: batch7Roles,
      locale: 'en',
    })
    expect(textEn).toContain("@#p2 is @#p1's Regular, @#p3 is @#p1's Drunk")
  })

  it('includes Qintianjian adjacent-evil false info branch in zh-CN and en', () => {
    const qtjZh = inferAbilitySuggestionReport(getWikiRoleDef('qintianjian'), {
      phaseKind: 'night',
      phaseIndex: 1,
      locale: 'zh-CN',
    })
    expect(qtjZh.primarySuggestions).toHaveLength(4)
    const falseAct = qtjZh.primarySuggestions[3]!.action
    if (falseAct.kind !== 'custom-quick-action') throw new Error('Expected Qintianjian false branch')
    expect(
      renderCustomQuickActionPipeline(falseAct, {
        actorToken: '@#p1',
        values: {},
        branchPicks: { 'qintianjian-false-direction': ['false-right'] },
        roles: batch7Roles,
        locale: 'zh-CN',
      }),
    ).toBe('由于邻近的玩家中有邪恶阵营，@#p1得知错误信息：右侧')

    const qtjEn = inferAbilitySuggestionReport(getWikiRoleDef('qintianjian'), {
      phaseKind: 'night',
      phaseIndex: 1,
      locale: 'en',
    })
    const falseActEn = qtjEn.primarySuggestions[3]!.action
    if (falseActEn.kind !== 'custom-quick-action') throw new Error('Expected Qintianjian en')
    expect(
      renderCustomQuickActionPipeline(falseActEn, {
        actorToken: '@#p1',
        values: {},
        branchPicks: { 'qintianjian-false-direction': ['false-tie'] },
        roles: batch7Roles,
        locale: 'en',
      }),
    ).toBe('Because a neighbor is Evil, @#p1 learned false info: Both sides equal')
  })

  it('resolves Xizi (Revised) and Jinweijun (Revised) by id, name, and ability text', () => {
    // Xizi (Revised) by id, name, and ability text
    for (const roleInput of [
      { id: 'xizigai', name: 'Xizi Revised', ability: '' },
      { id: 'custom_x', name: '戏子（改）', ability: '' },
      { id: 'xizi', name: '戏子', ability: '其他善良玩家醉酒（旅行者除外），你们互相认识且无法转变阵营，对调胜负结果，即使你失去能力。' },
    ]) {
      const rep = inferAbilitySuggestionReport(roleInput, { phaseKind: 'end', phaseIndex: 9 })
      expect(rep.primarySuggestions.map((s) => s.id)).toEqual(['curated-xizigai-swap'])
    }
    // Original Xizi remains original
    const origXizi = inferAbilitySuggestionReport(getWikiRoleDef('xizi'), {
      phaseKind: 'end',
      phaseIndex: 9,
    })
    expect(origXizi.primarySuggestions.map((s) => s.id)).toEqual(['curated-xizi-swap'])

    // Xizi (Revised) setup multi-select marks drunk
    const xzgSetup = inferAbilitySuggestionReport(
      { id: 'xizigai', name: '戏子（改）', ability: '' },
      { phaseKind: 'setup', phaseIndex: 0 },
    )
    const drunkAct = xzgSetup.primarySuggestions.find((s) => s.id === 'curated-xizigai-setup-drunk')?.action
    if (drunkAct?.kind !== 'custom-quick-action') throw new Error('Expected xizigai setup')
    const drunkText = renderCustomQuickActionPipeline(drunkAct, {
      actorToken: '@#p1',
      values: { players: ['p2', 'p3'] },
      branchPicks: { 'xizigai-drunk-mode': ['select-good'] },
      roles: batch7Roles,
      locale: 'zh-CN',
    })
    const xzgMatch = makeBatch7Match(
      [{ id: 's0', kind: 'setup', index: 0, label: 'Setup' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text: drunkText }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'xizigai' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        { id: 'p3', name: '丙', seatIndex: 2, roleId: 'librarian' },
      ],
    )
    const xzgEffects = collectCustomQuickActionPipelineStatusEffects(
      drunkAct,
      { 'xizigai-drunk-mode': ['select-good'] },
      { values: { players: ['p2', 'p3'] } },
    )
    expect(xzgEffects).toEqual([
      { playerId: 'p2', statusId: 'drunk', op: 'add' },
      { playerId: 'p3', statusId: 'drunk', op: 'add' },
    ])
    expect(deriveLivePlayerStatuses(xzgMatch).byPlayerId.get('p1')?.conditions).toEqual([])

    // Jinweijun (Revised) by id, name, and ability text
    for (const roleInput of [
      { id: 'jinweijungai', name: 'Jinweijun Revised', ability: '' },
      { id: 'custom_j', name: '禁卫军(改)', ability: '' },
      { id: 'jinweijun', name: '禁卫军', ability: '在你的首个夜晚，你要选择存活或死亡。“疯狂”地想要这样做的玩家可能会立即被处决。' },
    ]) {
      const rep = inferAbilitySuggestionReport(roleInput, { phaseKind: 'night', phaseIndex: 1 })
      expect(rep.primarySuggestions.map((s) => s.id)).toEqual([
        'curated-jinweijungai-n1',
        'curated-jinweijungai-execute',
      ])
    }
    // Original Jinweijun execution survival branch
    const jwjExec = inferAbilitySuggestionReport(getWikiRoleDef('jinweijun'), {
      phaseKind: 'day',
      phaseIndex: 1,
    }).primarySuggestions[0]!.action
    if (jwjExec.kind !== 'custom-quick-action') throw new Error('Expected jinweijun exec')
    const jwjSurv = renderCustomQuickActionPipeline(jwjExec, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'jinweijun-exec-outcome': ['exec-survive'] },
      roles: batch7Roles,
      locale: 'zh-CN',
    })
    const jwjMatch = makeBatch7Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: jwjSurv }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'jinweijun' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    expect(deriveLivePlayerStatuses(jwjMatch).byPlayerId.get('p2')?.dead).toBe(false)
    expect(findRecentExecutedPlayerId(jwjMatch, 'd1')).toBeUndefined()
  })

  it('verifies key mechanics: oncePerGame fixes, substitute death, alignment turns, cognitive override, ability gain/loss, poison/clear, and dead gating', () => {
    // Shijie & Jiaohuazi are NOT once per game
    expect(inferAbilitySuggestionReport(getWikiRoleDef('shijie')).mechanics?.oncePerGame).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('jiaohuazi')).mechanics?.oncePerGame).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('ganshiren')).mechanics?.worksWhileDead).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('jinyiwei')).mechanics?.worksWhileDead).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('hundun')).mechanics?.worksWhileDead).toBe(false)

    // Geling & Shusheng follow-up night actions stay primary after once-per-game daytime use
    const gelingUsedN2 = inferAbilitySuggestionReport(getWikiRoleDef('geling'), {
      phaseKind: 'night',
      phaseIndex: 2,
      alreadyUsedOnceAbility: true,
    })
    expect(gelingUsedN2.primarySuggestions.map((s) => s.id)).toEqual(['curated-geling-night-death'])
    const shushengUsedN2 = inferAbilitySuggestionReport(getWikiRoleDef('shusheng'), {
      phaseKind: 'night',
      phaseIndex: 2,
      alreadyUsedOnceAbility: true,
    })
    expect(shushengUsedN2.primarySuggestions.map((s) => s.id)).toEqual(['curated-shusheng-extra-kill'])

    // Jinyiwei substitute death marks ONLY p1 dead (zh-CN & en)
    for (const loc of ['zh-CN', 'en'] as const) {
      const act = inferAbilitySuggestionReport(getWikiRoleDef('jinyiwei'), { locale: loc })
        .suggestions.find((s) => s.id === 'curated-jinyiwei-substitute')!.action
      if (act.kind !== 'custom-quick-action') throw new Error('Expected jinyiwei sub')
      const text = renderCustomQuickActionPipeline(act, {
        actorToken: '@#p1',
        values: { target: 'p2' },
        branchPicks: {},
        roles: batch7Roles,
        locale: loc,
      })
      const m = makeBatch7Match(
        [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
        [{ id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:00:00.000Z', payload: {}, text }],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'jinyiwei' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      )
      const st = deriveLivePlayerStatuses(m)
      expect(st.byPlayerId.get('p1')?.dead, `jinyiwei p1 ${loc}`).toBe(true)
      expect(st.byPlayerId.get('p2')?.dead, `jinyiwei p2 ${loc}`).toBe(false)
    }

    // Wudaozhe setup cognitive override -> transform to Townsfolk
    const wdSetup = inferAbilitySuggestionReport(getWikiRoleDef('wudaozhe'), { phaseKind: 'setup', phaseIndex: 0 })
      .primarySuggestions[0]!.action
    const wdTrans = inferAbilitySuggestionReport(getWikiRoleDef('wudaozhe'), { phaseKind: 'day', phaseIndex: 1 })
      .suggestions.find((s) => s.id === 'curated-wudaozhe-transform')!.action
    if (wdSetup.kind !== 'custom-quick-action' || wdTrans.kind !== 'custom-quick-action') {
      throw new Error('Expected wudaozhe actions')
    }
    const wdM = makeBatch7Match(
      [
        { id: 's0', kind: 'setup', index: 0, label: 'S0' },
        { id: 'n1', kind: 'night', index: 1, label: 'N1' },
      ],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 's0',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(wdSetup, {
            actorToken: '@#p1',
            values: { role: 'butler' },
            branchPicks: {},
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'n1',
          at: '2026-12-22T00:01:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(wdTrans, {
            actorToken: '@#p1',
            values: { target: 'p2', role: 'washerwoman' },
            branchPicks: {},
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'wudaozhe' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'poisoner' },
      ],
    )
    const wdTl = derivePlayerTimeline(wdM)
    expect(wdTl.playersAfterPhase.get('s0')?.find((p) => p.id === 'p1')?.roleId).toBe('butler')
    expect(wdTl.playersAfterPhase.get('s0')?.find((p) => p.id === 'p1')?.cognitiveOverrideRoleId).toBe('wudaozhe')
    expect(wdTl.latestPlayers.find((p) => p.id === 'p1')?.roleId).toBe('washerwoman')

    // Jiaohuazi beg gains ability, dawn clears gained abilities
    const jhzBeg = inferAbilitySuggestionReport(getWikiRoleDef('jiaohuazi')).suggestions.find(
      (s) => s.id === 'curated-jiaohuazi-beg',
    )!.action
    const jhzDawn = inferAbilitySuggestionReport(getWikiRoleDef('jiaohuazi')).suggestions.find(
      (s) => s.id === 'curated-jiaohuazi-dawn-lose',
    )!.action
    if (jhzBeg.kind !== 'custom-quick-action' || jhzDawn.kind !== 'custom-quick-action') {
      throw new Error('Expected jiaohuazi actions')
    }
    const jhzM = makeBatch7Match(
      [
        { id: 'd1', kind: 'day', index: 1, label: 'D1' },
        { id: 'd2', kind: 'day', index: 2, label: 'D2' },
      ],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(jhzBeg, {
            actorToken: '@#p1',
            values: { target: 'p2', role: 'washerwoman' },
            branchPicks: { 'jiaohuazi-beg-grant': ['grant-ability'] },
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'd2',
          at: '2026-12-22T00:01:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(jhzDawn, {
            actorToken: '@#p1',
            values: {},
            branchPicks: {},
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'jiaohuazi' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'librarian' },
      ],
    )
    const jhzTl = derivePlayerTimeline(jhzM)
    expect(
      jhzTl.playersAfterPhase
        .get('d1')
        ?.find((p) => p.id === 'p1')
        ?.gainedAbilities?.map((g) => (g.kind === 'role' ? g.roleId : undefined)),
    ).toEqual(['washerwoman'])
    expect(jhzTl.latestPlayers.find((p) => p.id === 'p1')?.gainedAbilities ?? []).toEqual([])

    // Nichen & Humeiniang turn evil
    for (const [roleId, actionId, picks] of [
      ['nichen', 'curated-nichen-turn-evil', { 'nichen-who-first': ['actor-first'] }],
      ['humeiniang', 'curated-humeiniang-turn-evil', {}],
    ] as const) {
      const act = inferAbilitySuggestionReport(getWikiRoleDef(roleId)).suggestions.find(
        (s) => s.id === actionId,
      )!.action
      if (act.kind !== 'custom-quick-action') throw new Error(`Expected ${roleId}`)
      const m = makeBatch7Match(
        [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
        [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: 'n2',
            at: '2026-12-22T00:00:00.000Z',
            payload: {},
            text: renderCustomQuickActionPipeline(act, {
              actorToken: '@#p1',
              values: { target: 'p2' },
              branchPicks: picks,
              roles: batch7Roles,
              locale: 'zh-CN',
            }),
          },
        ],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      )
      expect(derivePlayerTimeline(m).latestPlayers.find((p) => p.id === 'p2')?.alignment, roleId).toBe('evil')
    }

    // Hundun poisons all Good and dusk clears poison
    const hdPoison = inferAbilitySuggestionReport(getWikiRoleDef('hundun')).suggestions.find(
      (s) => s.id === 'curated-hundun-poison',
    )!.action
    const hdClear = inferAbilitySuggestionReport(getWikiRoleDef('hundun')).suggestions.find(
      (s) => s.id === 'curated-hundun-dusk-clear',
    )!.action
    if (hdPoison.kind !== 'custom-quick-action' || hdClear.kind !== 'custom-quick-action') {
      throw new Error('Expected hundun actions')
    }
    const hdM = makeBatch7Match(
      [
        { id: 'n2', kind: 'night', index: 2, label: 'N2' },
        { id: 'd2', kind: 'day', index: 2, label: 'D2' },
      ],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(hdPoison, {
            actorToken: '@#p1',
            values: {},
            branchPicks: { 'hundun-poison-scope': ['all-good'] },
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'd2',
          at: '2026-12-22T00:01:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(hdClear, {
            actorToken: '@#p1',
            values: {},
            branchPicks: {},
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'hundun' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    const hdSt = deriveLivePlayerStatuses(hdM)
    expect(hdSt.statusBeforeEvent.get('e2')?.get('p2')?.conditions).toContain('poisoned')
    expect(hdSt.byPlayerId.get('p2')?.conditions).toEqual([])

    // Qiongqi outsider-died marker does NOT re-trigger death; special night marks both dead
    const qqMark = inferAbilitySuggestionReport(getWikiRoleDef('qiongqi')).suggestions.find(
      (s) => s.id === 'curated-qiongqi-outsider-died',
    )!.action
    if (qqMark.kind !== 'custom-quick-action') throw new Error('Expected qiongqi mark')
    for (const loc of ['zh-CN', 'en'] as const) {
      const m = makeBatch7Match(
        [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
        [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: 'd1',
            at: '2026-12-22T00:00:00.000Z',
            payload: {},
            text: renderCustomQuickActionPipeline(qqMark, {
              actorToken: '@#p1',
              values: { target: 'p2' },
              branchPicks: {},
              roles: batch7Roles,
              locale: loc,
            }),
          },
        ],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'qiongqi' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'butler' },
        ],
      )
      expect(deriveLivePlayerStatuses(m).byPlayerId.get('p2')?.dead, `qiongqi mark ${loc}`).toBe(false)
    }

    // Taowu survive execution keeps Taowu alive and marks Minion lostOwnAbility
    const twAct = inferAbilitySuggestionReport(getWikiRoleDef('taowu')).suggestions.find(
      (s) => s.id === 'curated-taowu-survive',
    )!.action
    if (twAct.kind !== 'custom-quick-action') throw new Error('Expected taowu')
    const twM = makeBatch7Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(twAct, {
            actorToken: '@#p1',
            values: { target: 'p2' },
            branchPicks: { 'taowu-survive-cause': ['survive-exec'] },
            roles: batch7Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'taowu' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'poisoner' },
      ],
    )
    expect(deriveLivePlayerStatuses(twM).byPlayerId.get('p1')?.dead).toBe(false)
    expect(findRecentExecutedPlayerId(twM, 'd1')).toBeUndefined()
    expect(derivePlayerTimeline(twM).latestPlayers.find((p) => p.id === 'p2')?.lostOwnAbility).toBe(true)
  })
})

describe('Curated Batch 8: Shanyu Yulai (22 roles — 205/205 milestone)', () => {
  const shanyuIds = [
    'bingbi', 'chongfei', 'daoshi', 'fangshi', 'limao', 'qianke',
    'tixingguan', 'xuncha', 'yinluren', 'yishi', 'zhen', 'zhifu',
    'jiubao', 'rulianshi',
    'gudiao', 'huapi', 'mengpo', 'niangjiushi',
    'baojunnew', 'dianyuzhang', 'guhuoniao', 'jianning',
  ] as const

  const batch8Roles: RoleDef[] = [
    ...shanyuIds.map((id) => getWikiRoleDef(id)),
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'script-json' },
    { id: 'librarian', name: '图书管理员', faction: 'townsfolk', source: 'script-json' },
    { id: 'imp', name: '小恶魔', faction: 'demon', source: 'script-json' },
    { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'script-json' },
  ]

  function makeBatch8Match(
    phases: Match['phases'],
    events: Match['events'],
    players: Match['players'],
  ): Match {
    return {
      schemaVersion: 1,
      id: 'm-batch8',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: {
        id: 's-b8',
        name: 'Batch 8',
        origin: { kind: 'townsquare-json' },
        roles: batch8Roles,
      },
      players,
      phases,
      events,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
  }

  it('achieves 205/205 full coverage across wikiRoleIndex plus 2 revised variants', () => {
    expect(WIKI_ROLE_INDEX.roles).toHaveLength(205)
    for (const r of WIKI_ROLE_INDEX.roles) {
      expect(lookupCuratedRoleSpec(r.id), `missing curated role: ${r.id}`).toBeDefined()
    }
    const shanyuRoles = WIKI_ROLE_INDEX.roles.filter((r) => r.edition === '山雨欲来')
    expect(shanyuRoles).toHaveLength(22)
    for (const id of shanyuIds) {
      expect(lookupCuratedRoleSpec(id), `missing shanyu id: ${id}`).toBeDefined()
    }
  })

  it('fixes worksWhileDead and independent oncePerGame flags across Shanyu Yulai', () => {
    for (const id of ['daoshi', 'limao', 'rulianshi', 'mengpo', 'guhuoniao', 'jianning']) {
      expect(inferAbilitySuggestionReport(getWikiRoleDef(id)).mechanics?.worksWhileDead, id).toBe(false)
    }
    expect(inferAbilitySuggestionReport(getWikiRoleDef('gudiao')).mechanics?.oncePerGame).toBe(false)
    expect(inferAbilitySuggestionReport(getWikiRoleDef('guhuoniao')).mechanics?.oncePerGame).toBe(false)

    // Independent once-per-game actions do not fold nightly primary actions
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('gudiao'), {
        phaseKind: 'night',
        phaseIndex: 2,
        alreadyUsedOnceAbility: true,
      }).primarySuggestions[0]?.id,
    ).toBe('curated-gudiao-poison')
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('guhuoniao'), {
        phaseKind: 'night',
        phaseIndex: 2,
        alreadyUsedOnceAbility: true,
      }).primarySuggestions[0]?.id,
    ).toBe('choose-then-death')
    expect(
      inferAbilitySuggestionReport(getWikiRoleDef('tixingguan'), {
        phaseKind: 'night',
        phaseIndex: 2,
        alreadyUsedOnceAbility: true,
      }).primarySuggestions[0]?.id,
    ).toBe('learn-player-is-role')
  })

  it('enforces Jianning user wording revision (#22) and kills only target2 when Good', () => {
    const jnAct = inferAbilitySuggestionReport(getWikiRoleDef('jianning')).suggestions.find(
      (s) => s.id === 'curated-jianning-minion-kill',
    )!.action
    if (jnAct.kind !== 'custom-quick-action') throw new Error('Expected jianning action')
    const rendered = renderCustomQuickActionPipeline(jnAct, {
      actorToken: '@#p1',
      values: { 'target:1': 'p2', 'target:2': 'p3' },
      branchPicks: { 'jianning-target-align': ['target-good'] },
      roles: batch8Roles,
      locale: 'zh-CN',
    })
    expect(rendered).toContain('因@#p1能力，当晚，死亡的爪牙@#p2')
    const effects = collectCustomQuickActionPipelineStatusEffects(
      jnAct,
      { 'jianning-target-align': ['target-good'] },
      { values: { 'target:1': 'p2', 'target:2': 'p3' } },
    )
    expect(effects).toEqual([{ playerId: 'p3', statusId: 'dead', op: 'add' }])

    const m = makeBatch8Match(
      [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:00:00.000Z', payload: {}, text: rendered }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'jianning' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'poisoner' },
        { id: 'p3', name: '丙', seatIndex: 2, roleId: 'washerwoman' },
      ],
    )
    const st = deriveLivePlayerStatuses(m)
    expect(st.byPlayerId.get('p2')?.dead).toBe(false)
    expect(st.byPlayerId.get('p3')?.dead).toBe(true)
  })

  it('syncs Limao swap, Yishi ability loss, Jiubao drunk lifecycle, Rulianshi, Gudiao, Huapi, Mengpo, Dianyuzhang, and Guhuoniao', () => {
    // Limao swaps roles with Prince
    const limaoAct = inferAbilitySuggestionReport(getWikiRoleDef('limao')).suggestions.find(
      (s) => s.id === 'curated-limao-swap',
    )!.action
    if (limaoAct.kind !== 'custom-quick-action') throw new Error('Expected limao swap')
    const lmM = makeBatch8Match(
      [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(limaoAct, {
            actorToken: '@#p1',
            values: { target: 'p2', role: 'washerwoman' },
            branchPicks: {},
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'limao' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    const lmTl = derivePlayerTimeline(lmM)
    expect(lmTl.latestPlayers.find((p) => p.id === 'p1')?.roleId).toBe('washerwoman')
    expect(lmTl.latestPlayers.find((p) => p.id === 'p2')?.roleId).toBe('limao')

    // Yishi loses own ability when learning both Yes & No
    const ysAct = inferAbilitySuggestionReport(getWikiRoleDef('yishi')).suggestions.find(
      (s) => s.id === 'curated-yishi-result',
    )!.action
    if (ysAct.kind !== 'custom-quick-action') throw new Error('Expected yishi result')
    const ysM = makeBatch8Match(
      [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(ysAct, {
            actorToken: '@#p1',
            values: {},
            branchPicks: { 'yishi-result-branch': ['yes-lose'] },
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [{ id: 'p1', name: '甲', seatIndex: 0, roleId: 'yishi' }],
    )
    expect(derivePlayerTimeline(ysM).latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)

    // Jiubao: setup drunk, non-exec death sobers, shift moves drunk, exec persists
    const jbSetup = inferAbilitySuggestionReport(getWikiRoleDef('jiubao')).suggestions.find(
      (s) => s.id === 'curated-jiubao-drunk',
    )!.action
    const jbUpd = inferAbilitySuggestionReport(getWikiRoleDef('jiubao')).suggestions.find(
      (s) => s.id === 'curated-jiubao-update',
    )!.action
    if (jbSetup.kind !== 'custom-quick-action' || jbUpd.kind !== 'custom-quick-action') {
      throw new Error('Expected jiubao actions')
    }
    const jbSetupText = renderCustomQuickActionPipeline(jbSetup, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: {},
      roles: batch8Roles,
      locale: 'zh-CN',
    })
    const jbNonExec = renderCustomQuickActionPipeline(jbUpd, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'jiubao-update-mode': ['non-exec-death'] },
      roles: batch8Roles,
      locale: 'zh-CN',
    })
    const jbShift = renderCustomQuickActionPipeline(jbUpd, {
      actorToken: '@#p1',
      values: { 'target:1': 'p2', 'target:2': 'p3' },
      branchPicks: { 'jiubao-update-mode': ['neighbor-shift'] },
      roles: batch8Roles,
      locale: 'zh-CN',
    })
    const jbExec = renderCustomQuickActionPipeline(jbUpd, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'jiubao-update-mode': ['exec-persist'] },
      roles: batch8Roles,
      locale: 'zh-CN',
    })
    const jbPlayers: Match['players'] = [
      { id: 'p1', name: '甲', seatIndex: 0, roleId: 'jiubao' },
      { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      { id: 'p3', name: '丙', seatIndex: 2, roleId: 'librarian' },
    ]
    const jbNonExecM = makeBatch8Match(
      [{ id: 's0', kind: 'setup', index: 0, label: 'S0' }, { id: 'n2', kind: 'night', index: 2, label: 'N2' }],
      [
        { id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text: jbSetupText },
        { id: 'e2', typeId: 'custom', phaseId: 'n2', at: '2026-12-22T00:01:00.000Z', payload: {}, text: jbNonExec },
      ],
      jbPlayers,
    )
    expect(deriveLivePlayerStatuses(jbNonExecM).byPlayerId.get('p2')?.conditions).toEqual([])
    const jbShiftM = makeBatch8Match(
      [{ id: 's0', kind: 'setup', index: 0, label: 'S0' }, { id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [
        { id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text: jbSetupText },
        { id: 'e2', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:01:00.000Z', payload: {}, text: jbShift },
      ],
      jbPlayers,
    )
    const jbShiftSt = deriveLivePlayerStatuses(jbShiftM)
    expect(jbShiftSt.byPlayerId.get('p2')?.conditions).toEqual([])
    expect(jbShiftSt.byPlayerId.get('p3')?.conditions).toEqual(['drunk'])
    const jbExecM = makeBatch8Match(
      [{ id: 's0', kind: 'setup', index: 0, label: 'S0' }, { id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [
        { id: 'e1', typeId: 'custom', phaseId: 's0', at: '2026-12-22T00:00:00.000Z', payload: {}, text: jbSetupText },
        { id: 'e2', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:01:00.000Z', payload: {}, text: jbExec },
      ],
      jbPlayers,
    )
    expect(deriveLivePlayerStatuses(jbExecM).byPlayerId.get('p2')?.conditions).toEqual(['drunk'])

    // Rulianshi becomes Evil Demon & loses ability at <=4 alive
    const rlsAct = inferAbilitySuggestionReport(getWikiRoleDef('rulianshi')).suggestions.find(
      (s) => s.id === 'curated-rulianshi-become-demon',
    )!.action
    const rlsLose = inferAbilitySuggestionReport(getWikiRoleDef('rulianshi')).suggestions.find(
      (s) => s.id === 'curated-rulianshi-lose-ability',
    )!.action
    if (rlsAct.kind !== 'custom-quick-action' || rlsLose.kind !== 'custom-quick-action') {
      throw new Error('Expected rulianshi actions')
    }
    const rlsM = makeBatch8Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(rlsAct, {
            actorToken: '@#p1',
            values: { target: 'p2', role: 'imp' },
            branchPicks: {},
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'rulianshi' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'imp' },
      ],
    )
    const rlsP1 = derivePlayerTimeline(rlsM).latestPlayers.find((p) => p.id === 'p1')
    expect(rlsP1?.roleId).toBe('imp')
    expect(rlsP1?.alignment).toBe('evil')

    const rlsLoseM = makeBatch8Match(
      [{ id: 'd2', kind: 'day', index: 2, label: 'D2' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(rlsLose, {
            actorToken: '@#p1',
            values: {},
            branchPicks: {},
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [{ id: 'p1', name: '甲', seatIndex: 0, roleId: 'rulianshi' }],
    )
    expect(derivePlayerTimeline(rlsLoseM).latestPlayers.find((p) => p.id === 'p1')?.lostOwnAbility).toBe(true)

    // Huapi marks dead then revives on rebirth
    const hpCorpse = inferAbilitySuggestionReport(getWikiRoleDef('huapi')).suggestions.find(
      (s) => s.id === 'curated-huapi-corpse',
    )!.action
    const hpRebirth = inferAbilitySuggestionReport(getWikiRoleDef('huapi')).suggestions.find(
      (s) => s.id === 'curated-huapi-rebirth',
    )!.action
    if (hpCorpse.kind !== 'custom-quick-action' || hpRebirth.kind !== 'custom-quick-action') {
      throw new Error('Expected huapi actions')
    }
    const hpM = makeBatch8Match(
      [{ id: 'n1', kind: 'night', index: 1, label: 'N1' }, { id: 'n2', kind: 'night', index: 2, label: 'N2' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n1',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(hpCorpse, {
            actorToken: '@#p1',
            values: { target: 'p2' },
            branchPicks: {},
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:01:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(hpRebirth, {
            actorToken: '@#p1',
            values: { target: 'p2' },
            branchPicks: {},
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'huapi' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    const hpSt = deriveLivePlayerStatuses(hpM)
    expect(hpSt.statusBeforeEvent.get('e2')?.get('p2')?.dead).toBe(true)
    expect(hpSt.byPlayerId.get('p2')?.dead).toBe(false)

    // Mengpo option 1 loses own ability; option 2 kills; protected does not die
    const mpAct = inferAbilitySuggestionReport(getWikiRoleDef('mengpo')).suggestions[0]!.action
    if (mpAct.kind !== 'custom-quick-action') throw new Error('Expected mengpo action')
    const mpOpt1M = makeBatch8Match(
      [{ id: 'n2', kind: 'night', index: 2, label: 'N2' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'n2',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(mpAct, {
            actorToken: '@#p1',
            values: { target: 'p2' },
            branchPicks: { 'mengpo-decision': ['opt-lose-ability'] },
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'mengpo' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    expect(derivePlayerTimeline(mpOpt1M).latestPlayers.find((p) => p.id === 'p2')?.lostOwnAbility).toBe(true)
    expect(
      collectCustomQuickActionPipelineStatusEffects(mpAct, { 'mengpo-decision': ['opt-die-keep'] }, { values: { target: 'p2' } }),
    ).toEqual([{ playerId: 'p2', statusId: 'dead', op: 'add' }])
    expect(
      collectCustomQuickActionPipelineStatusEffects(mpAct, { 'mengpo-decision': ['opt-die-protected'] }, { values: { target: 'p2' } }),
    ).toEqual([])

    // Dianyuzhang day mark does NOT re-trigger death (zh-CN & en); resolve kills remaining sentenced
    const dyzMark = inferAbilitySuggestionReport(getWikiRoleDef('dianyuzhang')).suggestions.find(
      (s) => s.id === 'curated-dianyuzhang-day-mark',
    )!.action
    if (dyzMark.kind !== 'custom-quick-action') throw new Error('Expected dianyuzhang mark')
    for (const loc of ['zh-CN', 'en'] as const) {
      const m = makeBatch8Match(
        [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
        [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: 'd1',
            at: '2026-12-22T00:00:00.000Z',
            payload: {},
            text: renderCustomQuickActionPipeline(dyzMark, {
              actorToken: '@#p1',
              values: { target: 'p2' },
              branchPicks: {},
              roles: batch8Roles,
              locale: loc,
            }),
          },
        ],
        [
          { id: 'p1', name: '甲', seatIndex: 0, roleId: 'dianyuzhang' },
          { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
        ],
      )
      expect(deriveLivePlayerStatuses(m).byPlayerId.get('p2')?.dead, `dianyuzhang mark ${loc}`).toBe(false)
    }

    // Guhuoniao gains executed Minion ability
    const ghnAct = inferAbilitySuggestionReport(getWikiRoleDef('guhuoniao')).suggestions.find(
      (s) => s.id === 'curated-guhuoniao-gain',
    )!.action
    if (ghnAct.kind !== 'custom-quick-action') throw new Error('Expected guhuoniao gain')
    const ghnM = makeBatch8Match(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'd1',
          at: '2026-12-22T00:00:00.000Z',
          payload: {},
          text: renderCustomQuickActionPipeline(ghnAct, {
            actorToken: '@#p1',
            values: { target: 'p2', role: 'poisoner' },
            branchPicks: {},
            roles: batch8Roles,
            locale: 'zh-CN',
          }),
        },
      ],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'guhuoniao' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'poisoner' },
      ],
    )
    expect(
      derivePlayerTimeline(ghnM)
        .latestPlayers.find((p) => p.id === 'p1')
        ?.gainedAbilities?.map((g) => (g.kind === 'role' ? g.roleId : undefined)),
    ).toEqual(['poisoner'])

    // Gudiao poisons target
    const gdPoison = inferAbilitySuggestionReport(getWikiRoleDef('gudiao')).suggestions.find(
      (s) => s.id === 'curated-gudiao-poison',
    )!.action
    if (gdPoison.kind !== 'custom-quick-action') throw new Error('Expected gudiao poison')
    expect(
      collectCustomQuickActionPipelineStatusEffects(gdPoison, {}, { values: { target: 'p2', role: 'washerwoman' } }),
    ).toEqual([{ playerId: 'p2', statusId: 'poisoned', op: 'add' }])
  })
})

describe('Distilled generic & homebrew inference (unindexed zh-CN & en roles)', () => {
  const hbRoles: RoleDef[] = [
    { id: 'hbjudge', name: '自制判官', faction: 'townsfolk', source: 'script-json' },
    { id: 'hbguard', name: '自制护卫', faction: 'townsfolk', source: 'script-json' },
    { id: 'hbdrunk', name: '自制伪装者', faction: 'outsider', source: 'script-json' },
    { id: 'hbseal', name: '自制封印者', faction: 'minion', source: 'script-json' },
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'script-json' },
  ]

  function makeHbMatch(
    phases: Match['phases'],
    events: Match['events'],
    players: Match['players'],
  ): Match {
    return {
      schemaVersion: 1,
      id: 'm-hb',
      perspective: 'storyteller-omniscient',
      settings: { showPrepPhase: false, showSeatNumbers: true, allowAliases: false },
      script: { id: 's-hb', name: 'Homebrew', origin: { kind: 'townsquare-json' }, roles: hbRoles },
      players,
      phases,
      events,
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T00:00:00.000Z',
    }
  }

  it('infers structured Storyteller visit, forced execution survival branch, strict team-loses, endgame swap, cognitive override, substitute death, and target ability loss for Chinese homebrew roles', () => {
    const visit = inferAbilitySuggestionReport({
      id: 'hbvisit',
      name: '自制访客',
      ability: '每个白天限一次，你可以拜访说书人并获得一条线索。',
    })
    expect(visit.mechanics?.oncePerGame).toBe(false)
    expect(visit.suggestions.map((s) => s.id)).toEqual(['fallback-visit-storyteller'])

    const execRep = inferAbilitySuggestionReport({
      id: 'hbjudge',
      name: '自制判官',
      ability: '违背规则的玩家可能会被立即处决。',
    })
    const execAct = execRep.suggestions.find((s) => s.id === 'fallback-forced-execution')?.action
    if (execAct?.kind !== 'custom-quick-action') throw new Error('Expected fallback execution')
    const survText = renderCustomQuickActionPipeline(execAct, {
      actorToken: '@#p1',
      values: { target: 'p2' },
      branchPicks: { 'fallback-exec-outcome': ['exec-survive'] },
      roles: hbRoles,
      locale: 'zh-CN',
    })
    const execM = makeHbMatch(
      [{ id: 'd1', kind: 'day', index: 1, label: 'D1' }],
      [{ id: 'e1', typeId: 'custom', phaseId: 'd1', at: '2026-12-22T00:00:00.000Z', payload: {}, text: survText }],
      [
        { id: 'p1', name: '甲', seatIndex: 0, roleId: 'hbjudge' },
        { id: 'p2', name: '乙', seatIndex: 1, roleId: 'washerwoman' },
      ],
    )
    expect(deriveLivePlayerStatuses(execM).byPlayerId.get('p2')?.dead).toBe(false)
    expect(findRecentExecutedPlayerId(execM, 'd1')).toBeUndefined()

    const loseRepEvil = inferAbilitySuggestionReport(
      { id: 'hblose', name: '自制忌者', ability: '如果你死于处决，你的阵营落败。' },
      { actorAlignment: 'evil' },
    )
    const loseAct = loseRepEvil.suggestions.find((s) => s.id === 'fallback-team-loses')?.action
    if (loseAct?.kind !== 'custom-quick-action') throw new Error('Expected fallback team loses')
    const loseStep = loseAct.steps?.[0]
    if (loseStep?.kind !== 'branch') throw new Error('Expected branch')
    expect(loseStep.branches.map((b) => b.id)).toEqual(['evil-loses', 'good-loses'])
    for (const b of loseStep.branches) {
      expect(b.template).not.toContain('获胜')
    }

    const swapRep = inferAbilitySuggestionReport(
      { id: 'hbswap', name: '自制反转者', ability: '胜负结果会被对调，即使你已死亡。' },
      { phaseKind: 'end', phaseIndex: 9, actorDead: true },
    )
    expect(swapRep.primarySuggestions.map((s) => s.id)).toEqual(['fallback-invert-outcome'])

    const cogRep = inferAbilitySuggestionReport(
      { id: 'hbdrunk', name: '自制伪装者', ability: '你以为你是一个外来者，但你实际上不是。' },
      { phaseKind: 'setup', phaseIndex: 0 },
    )
    expect(cogRep.primarySuggestions.map((s) => s.id)).toEqual(['fallback-cognitive-override'])

    const guardRep = inferAbilitySuggestionReport({
      id: 'hbguard',
      name: '自制护卫',
      ability: '每个夜晚*，你要选择一名玩家：如果他在今晚死亡，你代替他死亡。',
    })
    expect(guardRep.suggestions.map((s) => s.id)).toEqual([
      'choose-guard',
      'fallback-substitute-death',
    ])

    const sealRep = inferAbilitySuggestionReport({
      id: 'hbseal',
      name: '自制封印者',
      ability: '每局游戏限一次，你可以让一名玩家失去自身能力。',
    })
    expect(sealRep.suggestions.some((s) => s.id === 'fallback-target-lose-ability')).toBe(true)
  })

  it('infers English homebrew roles cleanly with zero CJK leaks and guards passive defense', () => {
    const zhRe = /[\u4e00-\u9fff]/
    const cases = [
      { id: 'en_passive', name: 'Mirror Guard', ability: 'When another player chooses you at night, nothing happens.' },
      { id: 'en_visit', name: 'Chronicler', ability: 'Once per day, you may visit the Storyteller for a clue.' },
      { id: 'en_exec', name: 'Marshal', ability: 'A player who speaks falsely may be executed immediately.' },
      { id: 'en_lose', name: 'Martyr', ability: 'If you are executed, your team loses.' },
      { id: 'en_role', name: 'Mimic', ability: 'Each night, choose a Townsfolk character to gain their ability.' },
      { id: 'en_sub', name: 'Warden', ability: 'Each night*, choose a player: if they die, you die instead of them.' },
      { id: 'en_swap', name: 'Trickster', ability: 'Win and lose conditions are reversed, even if you are dead.' },
      { id: 'en_cog', name: 'Sleeper', ability: 'You think you are a Townsfolk, but you are a Minion.' },
    ]
    for (const c of cases) {
      const rep = inferAbilitySuggestionReport(c, { locale: 'en' })
      for (const s of rep.suggestions) {
        expect(s.label, `${c.id}.label`).not.toMatch(zhRe)
        expect(s.hint, `${c.id}.hint`).not.toMatch(zhRe)
        if (s.action.kind === 'custom-quick-action') {
          expect(s.action.template, `${c.id}.template`).not.toMatch(zhRe)
        }
      }
    }

    expect(
      inferAbilitySuggestionReport(cases[0], { locale: 'en' }).suggestions,
    ).toEqual([])
    expect(
      inferAbilitySuggestionReport(cases[1], { locale: 'en' }).suggestions.map((s) => s.id),
    ).toEqual(['fallback-visit-storyteller'])
    expect(
      inferAbilitySuggestionReport(cases[2], { locale: 'en' }).suggestions.map((s) => s.id),
    ).toEqual(['fallback-forced-execution'])
    const enLose = inferAbilitySuggestionReport(cases[3], { locale: 'en', actorAlignment: 'good' })
    expect(enLose.suggestions.map((s) => s.id)).toEqual(['fallback-team-loses'])
    const enRole = inferAbilitySuggestionReport(cases[4], { locale: 'en' })
    expect(enRole.suggestions[0]?.action).toEqual({ kind: 'choose-role', gainAbilityAfter: true })
    expect(
      inferAbilitySuggestionReport(cases[5], { locale: 'en' }).suggestions.map((s) => s.id),
    ).toEqual(['choose-guard', 'fallback-substitute-death'])
    expect(
      inferAbilitySuggestionReport(cases[6], { locale: 'en', phaseKind: 'end', phaseIndex: 9, actorDead: true })
        .primarySuggestions.map((s) => s.id),
    ).toEqual(['fallback-invert-outcome'])
    expect(
      inferAbilitySuggestionReport(cases[7], { locale: 'en', phaseKind: 'setup', phaseIndex: 0 })
        .primarySuggestions.map((s) => s.id),
    ).toEqual(['fallback-cognitive-override'])
  })
})

describe('Per-script custom quick action override', () => {
  it('promotes script custom quick actions over auto-inferred suggestions, supports zero-ability roles, and demotes used oncePerGame actions', () => {
    const customBlankRole: RoleDef = {
      id: 'herald',
      name: '宣告者',
      faction: 'townsfolk',
      ability: '',
      source: 'script-json',
    }
    const fortuneTeller = getTbRole('占卜师')

    const customQuickActionsByRoleId = {
      fortuneteller: [
        {
          id: 'ft-custom-1',
          label: '首夜固定宣告',
          template: '{actor}宣告了：今晚查验顺延',
          timing: 'first-night' as const,
          oncePerGame: true,
        },
        {
          id: 'ft-custom-2',
          label: '查验双人',
          template: '{actor}选择了{target1}和{target2}',
          timing: 'any' as const,
        },
      ],
      herald: [
        {
          id: 'herald-1',
          label: '宣告台词',
          template: '{actor}宣告：{text:台词}',
        },
      ],
    }

    const firstNightFt = inferPlayerAbilitySuggestionReport(
      fortuneTeller,
      [],
      {
        phaseKind: 'night',
        phaseIndex: 1,
        customQuickActionsByRoleId,
        usedCustomQuickActionIds: new Set<string>(),
      },
    )
    expect(firstNightFt.primarySuggestions.every((s) => s.isCustom)).toBe(true)
    expect(firstNightFt.primarySuggestions.map((s) => s.label)).toEqual([
      '首夜固定宣告',
      '查验双人',
    ])
    expect(
      firstNightFt.secondarySuggestions.some((s) => s.relevanceReason === '自动推荐'),
    ).toBe(true)

    const usedFirstNightFt = inferPlayerAbilitySuggestionReport(
      fortuneTeller,
      [],
      {
        phaseKind: 'night',
        phaseIndex: 1,
        customQuickActionsByRoleId,
        usedCustomQuickActionIds: new Set<string>(['ft-custom-1']),
      },
    )
    expect(usedFirstNightFt.primarySuggestions.map((s) => s.label)).toEqual(['查验双人'])
    expect(
      usedFirstNightFt.secondarySuggestions.some(
        (s) => s.label === '首夜固定宣告' && s.relevanceReason === '限次已用',
      ),
    ).toBe(true)

    const blankRoleReport = inferPlayerAbilitySuggestionReport(
      customBlankRole,
      [],
      {
        phaseKind: 'day',
        phaseIndex: 1,
        customQuickActionsByRoleId,
      },
    )
    expect(blankRoleReport.primarySuggestions.map((s) => s.label)).toEqual(['宣告台词'])
    expect(blankRoleReport.secondarySuggestions).toEqual([])
  })
})



