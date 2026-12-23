import { afterEach, describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import { setAppLocale } from '@/i18n'
import {
  defaultAlignmentForFaction,
  normalizeCustomAlignmentLabel,
  playerMentionToken,
  resolvePlayerMentionColor,
} from './customTextCompose'
import {
  CUSTOM_ALIGNMENT_COLOR_VARS,
  derivePlayerTimeline,
  extractPlayerStateChanges,
  previewCustomAlignmentColor,
} from './playerTimeline'

function makeMatch(events: Match['events'] = []): Match {
  return {
    schemaVersion: 1,
    id: 'm-timeline',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [
        { id: 'dockworker', name: '码头工人', faction: 'townsfolk', source: 'user' },
        { id: 'meditator', name: '沉思者', faction: 'townsfolk', source: 'user' },
        { id: 'recluse', name: '陌客', faction: 'outsider', source: 'official' },
        { id: 'profiteer', name: '投机者', faction: 'minion', source: 'user' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
        { id: 'scapegoat', name: '替罪羊', faction: 'traveler', source: 'official' },
      ],
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p-a', seatIndex: 0, name: 'A', roleId: 'profiteer' },
      { id: 'p-b', seatIndex: 1, name: 'B', roleId: 'recluse' },
      { id: 'p-c', seatIndex: 2, name: 'C', roleId: 'dockworker' },
      { id: 'p-d', seatIndex: 3, name: 'D' },
      { id: 'p-e', seatIndex: 4, name: 'E', roleId: 'imp' },
      { id: 'p-f', seatIndex: 5, name: 'F', roleId: 'scapegoat' },
    ],
    phases: [
      { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
      { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
    ],
    events,
    perspective: 'storyteller-omniscient',
  }
}

describe('defaultAlignmentForFaction & resolvePlayerMentionColor', () => {
  it('defaults townsfolk and outsider to good (blue), minion and demon to evil (red)', () => {
    expect(defaultAlignmentForFaction('townsfolk')).toBe('good')
    expect(defaultAlignmentForFaction('outsider')).toBe('good')
    expect(defaultAlignmentForFaction('minion')).toBe('evil')
    expect(defaultAlignmentForFaction('demon')).toBe('evil')
    expect(defaultAlignmentForFaction('traveler')).toBeUndefined()
    expect(defaultAlignmentForFaction(undefined)).toBeUndefined()
  })

  it('prefers explicit alignment color over base role faction color', () => {
    const minionRole = {
      id: 'profiteer',
      name: '投机者',
      faction: 'minion' as const,
      source: 'user' as const,
    }
    const townsfolkRole = {
      id: 'dockworker',
      name: '码头工人',
      faction: 'townsfolk' as const,
      source: 'user' as const,
    }

    expect(resolvePlayerMentionColor(minionRole, 'evil')).toBe('var(--evil)')
    expect(resolvePlayerMentionColor(minionRole, 'good')).toBe('var(--good)')
    expect(resolvePlayerMentionColor(townsfolkRole, 'evil')).toBe('var(--evil)')
    expect(
      resolvePlayerMentionColor(
        townsfolkRole,
        'custom:中立阵营',
        'var(--align-custom-1)',
      ),
    ).toBe('var(--align-custom-1)')
    expect(resolvePlayerMentionColor(undefined, 'good')).toBe('var(--good)')
    expect(resolvePlayerMentionColor(undefined, 'evil')).toBe('var(--evil)')
    expect(normalizeCustomAlignmentLabel('中立')).toBe('中立阵营')
    expect(normalizeCustomAlignmentLabel('中立阵营')).toBe('中立阵营')
    expect(normalizeCustomAlignmentLabel('  ')).toBe('')
  })
})

describe('derivePlayerTimeline', () => {
  it('initializes default alignments from round-table role assignments', () => {
    const timeline = derivePlayerTimeline(makeMatch())
    const byId = new Map(timeline.initialPlayers.map((p) => [p.id, p]))

    expect(byId.get('p-a')?.alignment).toBe('evil') // minion
    expect(byId.get('p-b')?.alignment).toBe('good') // outsider
    expect(byId.get('p-c')?.alignment).toBe('good') // townsfolk
    expect(byId.get('p-d')?.alignment).toBeUndefined() // unassigned
    expect(byId.get('p-e')?.alignment).toBe('evil') // demon
    expect(byId.get('p-f')?.alignment).toBeUndefined() // traveler
  })

  it('updates role dynamically for subsequent events after role change while keeping prior role on the change event itself', () => {
    const match = makeMatch([
      {
        id: 'e1',
        phaseId: 'setup',
        typeId: 'announce',
        text: `${playerMentionToken('p-c')}现在是@沉思者。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'setup',
        typeId: 'announce',
        text: `${playerMentionToken('p-c')}提名了${playerMentionToken('p-c')}（2票）。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)

    const beforeE1 = timeline.playersBeforeEvent
      .get('e1')!
      .find((p) => p.id === 'p-c')
    expect(beforeE1?.roleId).toBe('dockworker')
    expect(beforeE1?.alignment).toBe('good')

    const beforeE2 = timeline.playersBeforeEvent
      .get('e2')!
      .find((p) => p.id === 'p-c')
    expect(beforeE2?.roleId).toBe('meditator')
    expect(beforeE2?.alignment).toBe('good')

    const latestC = timeline.latestPlayers.find((p) => p.id === 'p-c')
    expect(latestC?.roleId).toBe('meditator')
    expect(latestC?.alignment).toBe('good')
  })

  it('updates alignment dynamically for subsequent events while preserving role', () => {
    const match = makeMatch([
      {
        id: 'e1',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-a')}现在是善良阵营。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-a')}提名了说书人。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)

    const beforeE1 = timeline.playersBeforeEvent
      .get('e1')!
      .find((p) => p.id === 'p-a')
    expect(beforeE1?.roleId).toBe('profiteer')
    expect(beforeE1?.alignment).toBe('evil')

    const beforeE2 = timeline.playersBeforeEvent
      .get('e2')!
      .find((p) => p.id === 'p-a')
    expect(beforeE2?.roleId).toBe('profiteer')
    expect(beforeE2?.alignment).toBe('good')
  })

  it('handles combined role + alignment changes, role-only keeping alignment, and unassigned gaining a role', () => {
    const match = makeMatch([
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        // C (good dockworker) becomes evil Imp
        text: `${playerMentionToken('p-c')}现在是邪恶阵营的@小恶魔。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'n1',
        typeId: 'announce',
        // A (evil profiteer) changes role ONLY to meditator -> stays evil!
        text: `${playerMentionToken('p-a')}现在是@沉思者。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e3',
        phaseId: 'n1',
        typeId: 'announce',
        // D (unassigned) becomes imp -> adopts demon default alignment (evil)
        text: `${playerMentionToken('p-d')}现在是@小恶魔。`,
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-c')}提名了${playerMentionToken('p-a')}。`,
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)
    const beforeE4 = new Map(
      timeline.playersBeforeEvent.get('e4')!.map((p) => [p.id, p]),
    )

    expect(beforeE4.get('p-c')).toMatchObject({
      roleId: 'imp',
      alignment: 'evil',
    })
    expect(beforeE4.get('p-a')).toMatchObject({
      roleId: 'meditator',
      alignment: 'evil',
    })
    expect(beforeE4.get('p-d')).toMatchObject({
      roleId: 'imp',
      alignment: 'evil',
    })
  })

  it('recalculates downstream states cleanly when events are ordered across phases', () => {
    const match = makeMatch([
      // Stored later in array, but belongs to earlier phase (setup)
      {
        id: 'e-later-phase',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-c')}提名了说书人。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-earlier-phase',
        phaseId: 'setup',
        typeId: 'announce',
        text: `${playerMentionToken('p-c')}现在是@沉思者。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)
    const beforeDay1 = timeline.playersBeforeEvent
      .get('e-later-phase')!
      .find((p) => p.id === 'p-c')
    expect(beforeDay1?.roleId).toBe('meditator')

    const afterSetup = timeline.playersAfterPhase
      .get('setup')!
      .find((p) => p.id === 'p-c')
    expect(afterSetup?.roleId).toBe('meditator')
  })

  it('extracts multiple chained changes and custom alignments from one event', () => {
    const match = makeMatch()
    const changes = extractPlayerStateChanges(
      `${playerMentionToken('p-c')}现在是@沉思者 ${playerMentionToken('p-a')}现在是中立阵营的@陌客。`,
      { roles: match.script.roles, players: match.players },
    )
    expect(changes).toEqual([
      { playerId: 'p-c', roleId: 'meditator' },
      { playerId: 'p-a', roleId: 'recluse', alignment: 'custom:中立阵营' },
    ])
  })

  it('assigns a unique unused color per custom alignment and reuses it for players in the same custom alignment', () => {
    const match = makeMatch([
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        // A (minion, initially evil red) -> 中立阵营
        text: `${playerMentionToken('p-a')}现在是中立阵营。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'n1',
        typeId: 'announce',
        // B (outsider, initially good blue) -> 第三阵营 (distinct unused color)
        text: `${playerMentionToken('p-b')}现在是第三阵营。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e3',
        phaseId: 'd1',
        typeId: 'announce',
        // C -> 中立阵营 (reuses A's 中立阵营 color)
        text: `${playerMentionToken('p-c')}现在是中立阵营。`,
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-a')}提名了说书人（3票）。`,
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)
    const beforeE1A = timeline.playersBeforeEvent
      .get('e1')!
      .find((p) => p.id === 'p-a')
    expect(beforeE1A?.alignment).toBe('evil')

    const beforeE4 = new Map(
      timeline.playersBeforeEvent.get('e4')!.map((p) => [p.id, p]),
    )
    const a = beforeE4.get('p-a')!
    const b = beforeE4.get('p-b')!
    const c = beforeE4.get('p-c')!

    expect(a.alignment).toBe('custom:中立阵营')
    expect(a.alignmentColor).toBe(CUSTOM_ALIGNMENT_COLOR_VARS[0])
    expect(b.alignment).toBe('custom:第三阵营')
    expect(b.alignmentColor).toBe(CUSTOM_ALIGNMENT_COLOR_VARS[1])
    expect(c.alignment).toBe('custom:中立阵营')
    expect(c.alignmentColor).toBe(a.alignmentColor)
    expect(a.alignmentColor).not.toBe(b.alignmentColor)
    expect(a.alignmentColor).not.toBe('var(--good)')
    expect(a.alignmentColor).not.toBe('var(--evil)')

    // Previewing next new custom alignment returns the next unused slot
    expect(
      previewCustomAlignmentColor('恋人', timeline.customAlignmentColors),
    ).toBe(CUSTOM_ALIGNMENT_COLOR_VARS[2])
    // Previewing an existing custom alignment returns its existing color
    expect(
      previewCustomAlignmentColor('中立', timeline.customAlignmentColors),
    ).toBe(CUSTOM_ALIGNMENT_COLOR_VARS[0])
  })

  it('tracks cognitive-override role changes and clears override on subsequent normal role change', () => {
    const base = makeMatch()
    const match: Match = {
      ...base,
      script: {
        ...base.script,
        roles: [
          ...base.script.roles,
          {
            id: 'drunk',
            name: '酒鬼',
            faction: 'outsider',
            ability: '你不知道你是酒鬼。你以为你是一个镇民角色，但其实你不是。',
            source: 'official',
          },
          {
            id: 'librarian',
            name: '图书管理员',
            faction: 'townsfolk',
            source: 'official',
          },
        ],
      },
      events: [
        {
          id: 'e1',
          phaseId: 'n1',
          typeId: 'announce',
          text: `${playerMentionToken('p-c')}现在是@酒鬼（以为自己是@图书管理员）。`,
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
        },
        {
          id: 'e2',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-a')}现在是善良阵营的@酒鬼（以为自己是@沉思者）。`,
          at: '2026-01-01T00:02:00.000Z',
          payload: {},
        },
        {
          id: 'e3',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-c')}现在是@小恶魔。`,
          at: '2026-01-01T00:03:00.000Z',
          payload: {},
        },
      ],
    }

    const parsed = extractPlayerStateChanges(
      `${playerMentionToken('p-c')}现在是@酒鬼（以为自己是@图书管理员）。`,
      { roles: match.script.roles, players: match.players },
    )
    expect(parsed).toEqual([
      {
        playerId: 'p-c',
        roleId: 'librarian',
        cognitiveOverrideRoleId: 'drunk',
      },
    ])

    const timeline = derivePlayerTimeline(match)
    // Before e2 (after e1): p-c is perceived as librarian, actually drunk
    const beforeE2C = timeline.playersBeforeEvent
      .get('e2')!
      .find((p) => p.id === 'p-c')
    expect(beforeE2C?.roleId).toBe('librarian')
    expect(beforeE2C?.cognitiveOverrideRoleId).toBe('drunk')

    // After e2 (before e3): p-a became good drunk believing meditator
    const beforeE3A = timeline.playersBeforeEvent
      .get('e3')!
      .find((p) => p.id === 'p-a')
    expect(beforeE3A?.roleId).toBe('meditator')
    expect(beforeE3A?.cognitiveOverrideRoleId).toBe('drunk')
    expect(beforeE3A?.alignment).toBe('good')

    // After e3 (latest): p-c changed to normal imp, clearing cognitive override
    const latestC = timeline.latestPlayers.find((p) => p.id === 'p-c')
    expect(latestC?.roleId).toBe('imp')
    expect(latestC?.cognitiveOverrideRoleId).toBeUndefined()
  })

  it('extracts role and alignment changes transparently across inline text color markup', () => {
    const match = makeMatch()
    const changes = extractPlayerStateChanges(
      `[#9E2A2B|${playerMentionToken('p-c')}现在是@沉思者] ${playerMentionToken('p-a')}[#1D56A3|现在是中立阵营]。`,
      { roles: match.script.roles, players: match.players },
    )
    expect(changes).toEqual([
      { playerId: 'p-c', roleId: 'meditator' },
      { playerId: 'p-a', alignment: 'custom:中立阵营' },
    ])
  })

  it('tracks chronological gained script role and custom abilities without false positives', () => {
    const base = makeMatch()
    const match: Match = {
      ...base,
      script: {
        ...base.script,
        roles: [
          ...base.script.roles,
          { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
        ],
      },
      events: [
        {
          id: 'e-gain-role',
          phaseId: 'n1',
          typeId: 'announce',
          text: `${playerMentionToken('p-a')}获得了@投毒者的能力。`,
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
        },
        {
          id: 'e-chain-gain',
          phaseId: 'n1',
          typeId: 'announce',
          text: `${playerMentionToken('p-c')}选择了@沉思者，获得了@沉思者的能力。`,
          at: '2026-01-01T00:02:00.000Z',
          payload: {},
        },
        {
          id: 'e-gain-custom',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-b')}获得了每晚查看一名玩家阵营的能力。`,
          at: '2026-01-01T00:03:00.000Z',
          payload: {},
        },
        {
          id: 'e-non-ability',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-b')}获得了胜利。`,
          at: '2026-01-01T00:04:00.000Z',
          payload: {},
        },
      ],
    }

    const timeline = derivePlayerTimeline(match)

    // Before e-gain-role: p-a has no gained ability yet
    const beforeGainA = timeline.playersBeforeEvent
      .get('e-gain-role')!
      .find((p) => p.id === 'p-a')
    expect(beforeGainA?.gainedAbilities).toBeUndefined()

    // Before e-chain-gain: p-a now has 投毒者 ability
    const afterGainA = timeline.playersBeforeEvent
      .get('e-chain-gain')!
      .find((p) => p.id === 'p-a')
    expect(afterGainA?.gainedAbilities).toEqual([
      { kind: 'role', roleId: 'poisoner', roleName: '投毒者' },
    ])

    // Latest snapshot: p-c gained 沉思者 via chained clause, p-b gained custom ability once
    const latestC = timeline.latestPlayers.find((p) => p.id === 'p-c')
    expect(latestC?.gainedAbilities).toEqual([
      { kind: 'role', roleId: 'meditator', roleName: '沉思者' },
    ])

    const latestB = timeline.latestPlayers.find((p) => p.id === 'p-b')
    expect(latestB?.gainedAbilities).toEqual([{ kind: 'custom' }])
  })

  it('supports cause attribution, group & multi-player sync, chronological claimedRoles, and strictly isolates 【声称】 clauses', () => {
    const base = makeMatch()
    const match: Match = {
      ...base,
      script: {
        ...base.script,
        roles: [
          ...base.script.roles,
          { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
          { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
        ],
      },
      events: [
        {
          id: 'e-claim-1',
          phaseId: 'n1',
          typeId: 'announce',
          text: `${playerMentionToken('p-a')}声称自己是@共情者。`,
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
        },
        {
          id: 'e-claim-fake-mutate',
          phaseId: 'n1',
          typeId: 'announce',
          text: `${playerMentionToken('p-a')}【声称】现在是@小恶魔，${playerMentionToken('p-a')}【声称】获得了@投毒者的能力。`,
          at: '2026-01-01T00:02:00.000Z',
          payload: {},
        },
        {
          id: 'e-cause-change',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-b')}因${playerMentionToken('p-c')}的能力现在是@沉思者。`,
          at: '2026-01-01T00:03:00.000Z',
          payload: {},
        },
        {
          id: 'e-claim-2',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-a')}声称自己是@投毒者。`,
          at: '2026-01-01T00:04:00.000Z',
          payload: {},
        },
        {
          id: 'e-multi-gain',
          phaseId: 'd1',
          typeId: 'announce',
          text: `${playerMentionToken('p-b')}、${playerMentionToken('p-c')}一起获得了@共情者的能力。`,
          at: '2026-01-01T00:05:00.000Z',
          payload: {},
        },
      ],
    }

    const timeline = derivePlayerTimeline(match)
    const latestA = timeline.latestPlayers.find((p) => p.id === 'p-a')!
    const latestB = timeline.latestPlayers.find((p) => p.id === 'p-b')!
    const latestC = timeline.latestPlayers.find((p) => p.id === 'p-c')!

    // 【声称】 clauses must NOT change p-a's real role or gainedAbilities
    expect(latestA.roleId).toBe('profiteer')
    expect(latestA.gainedAbilities).toBeUndefined()
    // Chronological claimedRoles (latest last)
    expect(latestA.claimedRoles).toEqual([
      { roleId: 'empath', roleName: '共情者' },
      { roleId: 'poisoner', roleName: '投毒者' },
    ])

    // Cause-attributed role change applied only to p-b, NOT cause player p-c
    expect(latestB.roleId).toBe('meditator')
    expect(latestC.roleId).toBe('dockworker')

    // Multi-player gained ability applied to both p-b and p-c
    expect(latestB.gainedAbilities).toEqual([
      { kind: 'role', roleId: 'empath', roleName: '共情者' },
    ])
    expect(latestC.gainedAbilities).toEqual([
      { kind: 'role', roleId: 'empath', roleName: '共情者' },
    ])
  })
})

describe('derivePlayerTimeline English log transitions', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('tracks English role change, alignment change, gained ability, and claimed roles', () => {
    setAppLocale('en', { persist: false })
    const match = makeMatch([
      {
        id: 'en-1',
        phaseId: 'n1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')} is now @Imp.`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'en-2',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')} is now Evil alignment.`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'en-3',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-b')} gained @Recluse's ability.`,
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'en-4',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-c')} claimed to be @Scapegoat.`,
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)
    const a = timeline.latestPlayers.find((p) => p.id === 'p-a')!
    const b = timeline.latestPlayers.find((p) => p.id === 'p-b')!
    const c = timeline.latestPlayers.find((p) => p.id === 'p-c')!

    expect(a.roleId).toBe('imp')
    expect(a.alignment).toBe('evil')
    expect(b.gainedAbilities).toEqual([
      { kind: 'role', roleId: 'recluse', roleName: '陌客' },
    ])
    expect(c.claimedRoles?.[0]?.roleId).toBe('scapegoat')
  })

  it('tracks losing specific/all gained abilities, Preacher/own ability loss & restore, role-change auto-clear, storyteller prefix, and claim isolation', () => {
    const baseMatch = makeMatch([
      {
        id: 'ev-gain-1',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')}获得了@投毒者的能力，${playerMentionToken('p-a')}获得了@陌客的能力。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'ev-claim-lose',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')}【声称】失去了@投毒者的能力，${playerMentionToken('p-a')}【声称】失去了自身能力。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'ev-lose-one',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')}失去了@投毒者的能力。`,
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'ev-own-loss',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')}得知了被${playerMentionToken('p-b')}选中并失去能力。`,
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'ev-st-change',
        phaseId: 'd1',
        typeId: 'custom',
        text: `说书人使${playerMentionToken('p-a')}现在是@酒鬼（以为自己是@小恶魔）。`,
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
      {
        id: 'ev-lose-all',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-a')}失去了所有额外能力。`,
        at: '2026-01-01T00:06:00.000Z',
        payload: {},
      },
      {
        id: 'ev-own-en',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-b')} lost their own ability.`,
        at: '2026-01-01T00:07:00.000Z',
        payload: {},
      },
      {
        id: 'ev-own-restore',
        phaseId: 'd1',
        typeId: 'custom',
        text: `${playerMentionToken('p-b')} regained their own ability.`,
        at: '2026-01-01T00:08:00.000Z',
        payload: {},
      },
    ])
    const match: Match = {
      ...baseMatch,
      script: {
        ...baseMatch.script,
        roles: [
          ...baseMatch.script.roles,
          { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official', ability: '你以为你是一个镇民角色，但其实你不是。' },
          { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
        ],
      },
    }

    const timeline = derivePlayerTimeline(match)
    // Claimed loss must be ignored
    const afterClaim = timeline.playersBeforeEvent.get('ev-lose-one')!.find((p) => p.id === 'p-a')!
    expect(afterClaim.gainedAbilities).toHaveLength(2)
    expect(afterClaim.lostOwnAbility).toBeUndefined()

    // Specific role loss removes only poisoner, keeping recluse
    const afterLoseOne = timeline.playersBeforeEvent.get('ev-own-loss')!.find((p) => p.id === 'p-a')!
    expect(afterLoseOne.gainedAbilities?.map((g) => (g.kind === 'role' ? g.roleId : 'custom'))).toEqual(['recluse'])

    // Preacher sets lostOwnAbility
    const afterPreacher = timeline.playersBeforeEvent.get('ev-st-change')!.find((p) => p.id === 'p-a')!
    expect(afterPreacher.lostOwnAbility).toBe(true)

    // Storyteller role change with cognitive override clears lostOwnAbility but keeps gainedAbilities
    const afterChange = timeline.playersBeforeEvent.get('ev-lose-all')!.find((p) => p.id === 'p-a')!
    expect(afterChange.cognitiveOverrideRoleId).toBe('drunk')
    expect(afterChange.roleId).toBe('imp')
    expect(afterChange.lostOwnAbility).toBeUndefined()
    expect(afterChange.gainedAbilities?.map((g) => (g.kind === 'role' ? g.roleId : 'custom'))).toEqual(['recluse'])

    // Lose all clears remaining extra abilities
    const latestA = timeline.latestPlayers.find((p) => p.id === 'p-a')!
    expect(latestA.gainedAbilities).toBeUndefined()

    // EN lose own -> regain own
    const beforeRestore = timeline.playersBeforeEvent.get('ev-own-restore')!.find((p) => p.id === 'p-b')!
    expect(beforeRestore.lostOwnAbility).toBe(true)
    const latestB = timeline.latestPlayers.find((p) => p.id === 'p-b')!
    expect(latestB.lostOwnAbility).toBeUndefined()
  })

  it('parses natural Chinese role/alignment transitions without creating fake custom alignments', () => {
    const match = makeMatch([
      {
        id: 'zh-nat-1',
        phaseId: 'n1',
        typeId: 'announce',
        text: `${playerMentionToken('p-a')}变成了邪恶的@小恶魔。`,
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'zh-nat-2',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-b')}转为邪恶阵营。`,
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'zh-nat-3',
        phaseId: 'd1',
        typeId: 'announce',
        text: `${playerMentionToken('p-c')}变回了善良。`,
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
    ])

    const timeline = derivePlayerTimeline(match)
    const a = timeline.latestPlayers.find((p) => p.id === 'p-a')!
    const b = timeline.latestPlayers.find((p) => p.id === 'p-b')!
    const c = timeline.latestPlayers.find((p) => p.id === 'p-c')!

    expect(a.roleId).toBe('imp')
    expect(a.alignment).toBe('evil')
    expect(b.alignment).toBe('evil')
    expect(c.alignment).toBe('good')
  })
})


