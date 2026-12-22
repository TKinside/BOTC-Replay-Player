import { afterEach, describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { createEmptyMatch } from '@/application/createEmptyMatch'
import type { GameEvent, Match } from '@/domain'
import { setAppLocale } from '@/i18n'
import { computeTableNightViewState } from '@/ui/lib/nightGuidedFlow'
import { extractLifeStateChanges } from '@/ui/lib/fieldStatsReport'
import { inferAbilitySuggestionReport } from './abilitySuggestions'
import {
  buildFangGuJumpSnippet,
  deriveGlobalFangGuJumpState,
  FANG_GU_JUMP_PAYLOAD_KEY,
  isFangGuRole,
  isTrueOutsider,
  playerHasFangGuAbility,
  resolveDefaultFangGuMode,
} from './fangGu'
import {
  deriveLivePlayerStatuses,
  readGlobalFangGuJumpOverride,
  toggleGlobalFangGuJumpOverride,
} from './playerStatusSync'
import { derivePlayerTimeline } from './playerTimeline'

function makeSnvMatch(events: GameEvent[] = []): Match {
  const base = createEmptyMatch({
    title: '方古测试局',
    script: officialRoleLibrary.buildEditionSnapshot('snv'),
    initialPhaseMode: 'setup-and-night1',
  })
  return {
    ...base,
    players: [
      { id: 'p1', seatIndex: 0, name: '1号玩家', roleId: 'fanggu' },
      { id: 'p2', seatIndex: 1, name: '2号玩家', roleId: 'clockmaker' },
      { id: 'p3', seatIndex: 2, name: '3号玩家', roleId: 'mutant' },
      { id: 'p4', seatIndex: 3, name: '4号玩家', roleId: 'sweetheart' },
      {
        id: 'p5',
        seatIndex: 4,
        name: '5号玩家',
        roleId: 'savant',
        cognitiveOverrideRoleId: 'drunk',
      },
      { id: 'p6', seatIndex: 5, name: '6号玩家', roleId: 'philosopher' },
    ],
    phases: [
      { id: 's', kind: 'setup', index: 0, label: '准备' },
      { id: 'n1', kind: 'night', index: 1, label: '第1夜' },
      { id: 'd1', kind: 'day', index: 1, label: '第1天' },
      { id: 'n2', kind: 'night', index: 2, label: '第2夜' },
      { id: 'd2', kind: 'day', index: 2, label: '第2天' },
      { id: 'n3', kind: 'night', index: 3, label: '第3夜' },
    ],
    events,
  }
}

afterEach(() => {
  setAppLocale('zh-CN')
})

describe('fangGu core & abilitySuggestions', () => {
  it('emits a single recurring-night smart kill suggestion never demoted after kills', () => {
    const snv = officialRoleLibrary.buildEditionSnapshot('snv')
    const fanggu = snv.roles.find((r) => r.id === 'fanggu')!
    expect(isFangGuRole(fanggu)).toBe(true)

    const night2Report = inferAbilitySuggestionReport(fanggu, {
      phaseKind: 'night',
      phaseIndex: 2,
      actorDead: false,
      alreadyUsedOnceAbility: true,
      fangGuJumpUsed: false,
      scriptRoles: snv.roles,
    })

    expect(night2Report.suggestions).toHaveLength(2)
    expect(night2Report.primarySuggestions).toHaveLength(1)
    expect(night2Report.secondarySuggestions.map((s) => s.id)).toEqual([
      'curated-fanggu-setup',
    ])
    expect(night2Report.primarySuggestions[0]?.id).toBe('choose-fanggu-kill')
    expect(night2Report.primarySuggestions[0]?.hint).toContain('全局限一次')

    const usedReport = inferAbilitySuggestionReport(fanggu, {
      phaseKind: 'night',
      phaseIndex: 3,
      actorDead: false,
      alreadyUsedOnceAbility: true,
      fangGuJumpUsed: true,
      scriptRoles: snv.roles,
    })
    expect(usedReport.primarySuggestions).toHaveLength(1)
    expect(usedReport.primarySuggestions[0]?.hint).toContain('全局方古转化已使用')
  })

  it('detects normal Outsiders and cognitive-override Drunk as true Outsiders', () => {
    const match = makeSnvMatch()
    const tb = officialRoleLibrary.buildTroubleBrewingSnapshot()
    const rolesWithDrunk = [...match.script.roles, ...tb.roles.filter((r) => r.id === 'drunk')]

    expect(isTrueOutsider(match.players[1], rolesWithDrunk)).toBe(false) // clockmaker
    expect(isTrueOutsider(match.players[2], rolesWithDrunk)).toBe(true) // mutant
    expect(isTrueOutsider(match.players[4], rolesWithDrunk)).toBe(true) // savant/drunk

    expect(
      resolveDefaultFangGuMode({
        targetIds: ['p5'],
        players: match.players,
        roles: rolesWithDrunk,
        fangGuJumpUsed: false,
      }),
    ).toBe('jump')

    expect(
      resolveDefaultFangGuMode({
        targetIds: ['p3'],
        players: match.players,
        roles: rolesWithDrunk,
        fangGuJumpUsed: true,
      }),
    ).toBe('kill')

    expect(
      resolveDefaultFangGuMode({
        targetIds: ['p3'],
        players: match.players,
        roles: rolesWithDrunk,
        fangGuJumpUsed: false,
        suppressAutoSync: true,
      }),
    ).toBe('none')
  })

  it('syncs zh-CN and en jump snippets across timeline, live statuses, life changes, and Night 3 order', () => {
    const roles = [
      ...officialRoleLibrary.buildEditionSnapshot('snv').roles,
      officialRoleLibrary.buildTroubleBrewingSnapshot().roles.find((r) => r.id === 'drunk')!,
    ]
    const jumpTextZh = `${buildFangGuJumpSnippet({
      actorToken: '@#p1',
      targetToken: '@#p5',
      scriptRoles: roles,
      locale: 'zh-CN',
    })}。`
    expect(jumpTextZh).toBe(
      '@#p1选择了@#p5，@#p5现在是邪恶阵营的@方古，@#p1代替@#p5死亡了。',
    )

    const match = makeSnvMatch([
      {
        id: 'ev-jump',
        typeId: 'announce',
        phaseId: 'n2',
        at: '2026-01-01T00:00:00.000Z',
        actorPlayerIds: ['p1'],
        targetPlayerIds: ['p5'],
        payload: { [FANG_GU_JUMP_PAYLOAD_KEY]: true },
        text: jumpTextZh,
      },
    ])
    match.script = { ...match.script, roles }

    const timeline = derivePlayerTimeline(match)
    const afterN2 = timeline.playersAfterPhase.get('n2')!
    const p5After = afterN2.find((p) => p.id === 'p5')!
    expect(p5After.roleId).toBe('fanggu')
    expect(p5After.cognitiveOverrideRoleId).toBeUndefined()
    expect(p5After.alignment).toBe('evil')

    const statuses = deriveLivePlayerStatuses(match, timeline)
    expect(statuses.byPlayerId.get('p1')?.dead).toBe(true)
    expect(statuses.byPlayerId.get('p5')?.dead).toBe(false)

    const lifeChanges = extractLifeStateChanges(match.events[0]!, {
      roles,
      players: timeline.playersBeforeEvent.get('ev-jump')!,
    })
    expect(lifeChanges).toEqual([{ playerId: 'p1', alive: false }])

    const n3Night = computeTableNightViewState({
      match,
      phase: match.phases[5],
      players: afterN2,
      liveStatusSync: statuses,
      timeline,
    })
    expect(n3Night.otherActors.find((s) => s.player.id === 'p1')?.dead).toBe(true)
    const p5NightSlot = n3Night.otherActors.find((s) => s.player.id === 'p5')
    expect(p5NightSlot?.roleId).toBe('fanggu')
    expect(p5NightSlot?.dead).toBe(false)
    expect(p5NightSlot?.exhausted).toBe(false)
    expect(
      n3Night.otherActors.filter((s) => !s.dead).map((s) => s.player.id),
    ).toEqual(['p6', 'p5', 'p4'])

    // English jump wording also parses identically across timeline & live status sync
    const enMatch = makeSnvMatch([
      {
        id: 'ev-jump-en',
        typeId: 'announce',
        phaseId: 'n2',
        at: '2026-01-01T00:00:00.000Z',
        actorPlayerIds: ['p1'],
        targetPlayerIds: ['p3'],
        payload: { [FANG_GU_JUMP_PAYLOAD_KEY]: true },
        text: `${buildFangGuJumpSnippet({
          actorToken: '@#p1',
          targetToken: '@#p3',
          scriptRoles: officialRoleLibrary.buildEditionSnapshot('snv', 'en').roles,
          locale: 'en',
        })}.`,
      },
    ])
    const enTimeline = derivePlayerTimeline(enMatch)
    const p3En = enTimeline.playersAfterPhase.get('n2')!.find((p) => p.id === 'p3')!
    expect(p3En.roleId).toBe('fanggu')
    expect(p3En.alignment).toBe('evil')
    const enStatuses = deriveLivePlayerStatuses(enMatch, enTimeline)
    expect(enStatuses.byPlayerId.get('p1')?.dead).toBe(true)
    expect(enStatuses.byPlayerId.get('p3')?.dead).toBe(false)
  })

  it('enforces global once-per-game state, ignores Scarlet Woman/claims, and supports rollback & manual toggle', () => {
    const match = makeSnvMatch([
      // Claimed Fang Gu jump does NOT count
      {
        id: 'ev-claim',
        typeId: 'announce',
        phaseId: 'd1',
        at: '2026-01-01T00:00:00.000Z',
        text: '@#p1【声称】@#p1选择了@#p3，@#p3现在是邪恶阵营的@方古，@#p1代替@#p3死亡了。',
        payload: {},
      },
      // Scarlet Woman becoming Fang Gu (no Fang Gu actor died in same event) does NOT count
      {
        id: 'ev-sw',
        typeId: 'announce',
        phaseId: 'd1',
        at: '2026-01-01T00:01:00.000Z',
        text: '@#p2现在是邪恶阵营的@方古。',
        payload: {},
      },
      // Night 2 hand-typed jump without payload flag DOES count via text fallback
      {
        id: 'ev-n2-jump',
        typeId: 'announce',
        phaseId: 'n2',
        at: '2026-01-01T00:02:00.000Z',
        actorPlayerIds: ['p1'],
        targetPlayerIds: ['p3'],
        payload: {},
        text: '@#p1选择了@#p3，@#p3现在是邪恶阵营的@方古，@#p1代替@#p3死亡了。',
      },
    ])

    // Viewing phase d1 (before Night 2 jump) -> still unused
    expect(deriveGlobalFangGuJumpState(match, { upToPhaseId: 'd1' }).used).toBe(false)

    // Viewing Night 2 or Night 3 -> globally used for ALL Fang Gus & gained-Fang-Gu actors
    const n3State = deriveGlobalFangGuJumpState(match, { upToPhaseId: 'n3' })
    expect(n3State.used).toBe(true)
    expect(n3State.autoUsed).toBe(true)
    expect(n3State.fromPlayerId).toBe('p1')
    expect(n3State.toPlayerId).toBe('p3')

    // Philosopher gaining Fang Gu ability is detected by playerHasFangGuAbility
    const gainedTimeline = derivePlayerTimeline({
      ...match,
      events: [
        ...match.events,
        {
          id: 'ev-philo',
          typeId: 'announce',
          phaseId: 'n3',
          at: '2026-01-01T00:03:00.000Z',
          text: '@#p6选择了@方古，获得了@方古的能力。',
          payload: {},
        },
      ],
    })
    const p6After = gainedTimeline.playersAfterPhase.get('n3')!.find((p) => p.id === 'p6')!
    expect(playerHasFangGuAbility(p6After, match.script.roles)).toBe(true)

    // Deleting Night 2 jump reverts auto state cleanly
    const afterDelete = { ...match, events: match.events.slice(0, 2) }
    expect(deriveGlobalFangGuJumpState(afterDelete).used).toBe(false)

    // Manual global override toggles and cleans up when matching autoUsed
    const overriddenUnused = toggleGlobalFangGuJumpOverride(
      match,
      n3State.used,
      n3State.autoUsed,
    )
    const withManualMatch: Match = {
      ...match,
      meta: { ...match.meta, playerStatusOverrides: overriddenUnused },
    }
    expect(readGlobalFangGuJumpOverride(withManualMatch)).toBe(false)
    expect(deriveGlobalFangGuJumpState(withManualMatch).used).toBe(false)

    // Toggle back to match autoUsed -> cleans up manual override
    const toggledBack = toggleGlobalFangGuJumpOverride(
      withManualMatch,
      false,
      n3State.autoUsed,
    )
    const cleanedMatch: Match = {
      ...match,
      meta: { ...match.meta, playerStatusOverrides: toggledBack },
    }
    expect(readGlobalFangGuJumpOverride(cleanedMatch)).toBeUndefined()
    expect(deriveGlobalFangGuJumpState(cleanedMatch).used).toBe(true)
  })
})
