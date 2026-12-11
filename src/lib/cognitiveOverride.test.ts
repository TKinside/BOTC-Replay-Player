import { afterEach, describe, expect, it } from 'vitest'
import type { RoleDef } from '@/domain'
import { setAppLocale } from '@/i18n'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { parseTownsquareScriptText } from '@/adapters/script/townsquareJson'
import {
  isCognitiveOverrideRole,
  listCognitiveOverrideRoles,
  resolveSeatRoles,
} from './cognitiveOverride'

function makeRole(overrides: Partial<RoleDef> & { id: string; name: string }): RoleDef {
  return {
    faction: 'townsfolk',
    source: 'script-json',
    ...overrides,
  }
}

describe('cognitiveOverride detection & resolution', () => {
  it('detects 酒鬼 in official Trouble Brewing snapshot via「你以为」ability text', () => {
    const tb = officialRoleLibrary.buildTroubleBrewingSnapshot()
    const detected = listCognitiveOverrideRoles(tb.roles)
    expect(detected.map((r) => r.id)).toEqual(['drunk'])
    expect(detected[0]?.name).toBe('酒鬼')
  })

  it('matches all roles containing「你以为」from imported Townsquare Script JSON', () => {
    const scriptJson = JSON.stringify([
      { id: '_meta', name: '测试剧本' },
      {
        id: 'librarian',
        name: '图书管理员',
        team: 'townsfolk',
        ability: '在你的首个夜晚，你会得知两名玩家和一个外来者角色：这两名玩家之一是该角色。',
      },
      {
        id: 'drunk',
        name: '酒鬼',
        team: 'outsider',
        ability: '你以为你是某个镇民角色，但其实不是。你喝醉了。',
      },
      {
        id: 'lunatic',
        name: '疯子',
        team: 'outsider',
        ability: '你以为你是一个恶魔，但其实你不是。恶魔知道你是疯子以及你在每个夜晚选择了哪些玩家。',
      },
      {
        id: 'marionette',
        name: '提线木偶',
        team: 'minion',
        ability: '你以为你是一个善良角色，但其实你不是。恶魔会知道你是提线木偶。',
      },
      {
        id: 'imp',
        name: '小恶魔',
        team: 'demon',
        ability: '每个夜晚*，你要选择一名玩家：他死亡。',
      },
    ])

    const parsed = parseTownsquareScriptText(scriptJson)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const detected = listCognitiveOverrideRoles(parsed.snapshot.roles)
    expect(detected.map((r) => r.name)).toEqual(['酒鬼', '疯子', '提线木偶'])
  })

  it('falls back to raw.ability when normalized ability is omitted', () => {
    const rawOnly = makeRole({
      id: 'custom_override',
      name: '假身份',
      faction: 'outsider',
      raw: { ability: '你以为自己是别的镇民。' },
    })
    const normal = makeRole({
      id: 'chef',
      name: '厨师',
      ability: '首个夜晚得知相邻邪恶玩家对数。',
    })

    expect(isCognitiveOverrideRole(rawOnly)).toBe(true)
    expect(isCognitiveOverrideRole(normal)).toBe(false)
  })

  it('resolves main perceived role, badge override role, true alignment role, and labels', () => {
    const roles: RoleDef[] = [
      makeRole({ id: 'librarian', name: '图书管理员', faction: 'townsfolk' }),
      makeRole({ id: 'drunk', name: '酒鬼', faction: 'outsider', ability: '你以为你是某个镇民角色' }),
      makeRole({ id: 'marionette', name: '提线木偶', faction: 'minion', ability: '你以为你是一个善良角色' }),
    ]

    const drunkLib = resolveSeatRoles(
      { roleId: 'librarian', cognitiveOverrideRoleId: 'drunk' },
      roles,
    )
    expect(drunkLib.mainRole?.id).toBe('librarian')
    expect(drunkLib.overrideRole?.id).toBe('drunk')
    expect(drunkLib.trueRole?.id).toBe('drunk')
    expect(drunkLib.seatRoleLabel).toBe('图书管理员（酒鬼）')
    expect(drunkLib.mentionRoleLabel).toBe('图书管理员/酒鬼')

    // Marionette thinking they are Librarian has trueRole = minion (evil alignment)
    const marionetteLib = resolveSeatRoles(
      { roleId: 'librarian', cognitiveOverrideRoleId: 'marionette' },
      roles,
    )
    expect(marionetteLib.trueRole?.faction).toBe('minion')
    expect(marionetteLib.seatRoleLabel).toBe('图书管理员（提线木偶）')

    // Override chosen before perceived role
    const pendingPerceived = resolveSeatRoles(
      { roleId: undefined, cognitiveOverrideRoleId: 'drunk' },
      roles,
    )
    expect(pendingPerceived.mainRole).toBeUndefined()
    expect(pendingPerceived.overrideRole?.id).toBe('drunk')
    expect(pendingPerceived.seatRoleLabel).toBe('酒鬼（待选认知）')
    expect(pendingPerceived.mentionRoleLabel).toBe('酒鬼')

    // Normal role without override
    const normal = resolveSeatRoles({ roleId: 'librarian' }, roles)
    expect(normal.overrideRole).toBeUndefined()
    expect(normal.trueRole?.id).toBe('librarian')
    expect(normal.seatRoleLabel).toBe('图书管理员')
    expect(normal.mentionRoleLabel).toBe('图书管理员')
  })

  it('derives true alignment in timeline, clears override on role change, and populates export seats', async () => {
    const { derivePlayerTimeline } = await import('./playerTimeline')
    const { buildExportDocument } = await import('./exportLayout')
    const { createEmptyMatch } = await import('@/application/createEmptyMatch')
    const { addPlayer, assignRole, assignCognitiveOverrideRole } = await import(
      '@/domain'
    )

    const roles: RoleDef[] = [
      makeRole({ id: 'librarian', name: '图书管理员', faction: 'townsfolk' }),
      makeRole({
        id: 'drunk',
        name: '酒鬼',
        faction: 'outsider',
        ability: '你以为你是某个镇民角色，但其实不是。你喝醉了。',
      }),
      makeRole({
        id: 'marionette',
        name: '提线木偶',
        faction: 'minion',
        ability: '你以为你是一个善良角色，但其实你不是。',
      }),
      makeRole({ id: 'imp', name: '小恶魔', faction: 'demon' }),
    ]

    let match = createEmptyMatch({
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'test-script',
        name: '测试剧本',
        roles,
      },
    })
    match = addPlayer(match, '肥猫')
    match = addPlayer(match, '阿强')
    const p1 = match.players[0]!
    const p2 = match.players[1]!
    match = assignRole(match, p1.id, 'librarian')
    match = assignCognitiveOverrideRole(match, p1.id, 'drunk')
    match = assignRole(match, p2.id, 'librarian')
    match = assignCognitiveOverrideRole(match, p2.id, 'marionette')

    match = {
      ...match,
      events: [
        {
          id: 'evt-1',
          typeId: 'custom_text',
          phaseId: match.phases[0]!.id,
          at: new Date().toISOString(),
          payload: {},
          text: `@#${p1.id}现在是@小恶魔。`,
        },
      ],
    }

    const timeline = derivePlayerTimeline(match)
    // Initial alignments reflect true override role (Drunk=good, Marionette=evil)
    expect(timeline.initialPlayers[0]?.alignment).toBe('good')
    expect(timeline.initialPlayers[1]?.alignment).toBe('evil')

    // Mid-game role change clears cognitiveOverrideRoleId
    expect(timeline.latestPlayers[0]?.roleId).toBe('imp')
    expect(timeline.latestPlayers[0]?.cognitiveOverrideRoleId).toBeUndefined()

    // Export document carries both main perceived role and badge overrideRole on initial seats
    const doc = buildExportDocument(match)
    expect(doc.seats[0]?.role?.id).toBe('librarian')
    expect(doc.seats[0]?.overrideRole?.id).toBe('drunk')
    expect(doc.seats[1]?.role?.id).toBe('librarian')
    expect(doc.seats[1]?.overrideRole?.id).toBe('marionette')
    expect(doc.phases[0]?.events[0]?.plainText).toBe('肥猫(图书管理员/酒鬼)现在是小恶魔。')
  })
})

describe('cognitiveOverride English support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('detects "You think you are" English ability text and resolves EN role labels', () => {
    setAppLocale('en', { persist: false })
    const tb = officialRoleLibrary.buildTroubleBrewingSnapshot('en')
    const detected = listCognitiveOverrideRoles(tb.roles)
    expect(detected.map((r) => r.id)).toEqual(['drunk'])
    expect(detected[0]?.name).toBe('Drunk')

    const customEn = makeRole({
      id: 'marionette',
      name: 'Marionette',
      faction: 'minion',
      ability: 'You think you are a good character, but you are not.',
    })
    expect(isCognitiveOverrideRole(customEn)).toBe(true)
  })
})
