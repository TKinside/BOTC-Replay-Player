import type { Match } from '@/domain'
import { setAppLocale } from '@/i18n'
import { describe, expect, it, afterEach } from 'vitest'
import {
  addPlayerCustomStatusOverride,
  customStatusKey,
  deriveLivePlayerStatuses,
  formatPlayerStatusBracket,
  formatPlayerStatusLabels,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  togglePlayerStatusOverride,
} from './playerStatusSync'

function makeMatch(events: Match['events'] = [], meta?: Match['meta']): Match {
  return {
    schemaVersion: 1,
    id: 'match-status',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [
        { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
        { id: 'librarian', name: '图书管理员', faction: 'townsfolk', source: 'official' },
        { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
      ],
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'librarian' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'poisoner' },
      { id: 'p3', seatIndex: 2, name: '卡罗', roleId: 'imp' },
    ],
    phases: [
      { id: 'setup', kind: 'setup', index: 0 },
      { id: 'n1', kind: 'night', index: 1 },
      { id: 'd1', kind: 'day', index: 1 },
      { id: 'n2', kind: 'night', index: 2 },
    ],
    events,
    perspective: 'storyteller-omniscient',
    meta,
  }
}

describe('deriveLivePlayerStatuses', () => {
  it('syncs death shroud, revival, poisoning, drunkenness, madness, and custom statuses in phase order', () => {
    const match = makeMatch([
      // Stored out of phase order in array: n2 recovery comes before n1 poison
      {
        id: 'e-n2-clear',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1恢复健康了（不再中毒）。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
      {
        id: 'e-n1-poison',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2使@#p1、@#p3[#16A34A|中毒了]。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-n1-mad',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2疯狂了：自己是@图书管理员。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-n1-drunk',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1醉酒了。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e-d1-exec',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p3被处决了。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'e-n2-custom',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1被迷住了。',
        at: '2026-01-01T00:06:00.000Z',
        payload: {},
        statusApply: [
          { playerId: 'p1', statusId: customStatusKey('被迷住了'), op: 'add' },
        ],
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    expect(res.byPlayerId.get('p1')).toEqual({
      dead: false,
      conditions: ['drunk'], // poisoned on n1, recovered on n2
      customStatuses: ['被迷住了'],
      hasManualOverride: false,
    })
    expect(res.byPlayerId.get('p2')).toEqual({
      dead: false,
      conditions: ['mad'], // 使@#p1、@#p3中毒 did NOT mark p2 poisoned
      customStatuses: [],
      hasManualOverride: false,
    })
    expect(res.byPlayerId.get('p3')).toEqual({
      dead: true,
      conditions: ['poisoned'],
      customStatuses: [],
      hasManualOverride: false,
    })
  })

  it('ignores 昨晚 summary lines and executed-but-survived sentences, and handles revival', () => {
    const match = makeMatch([
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        text: '[#DC2626|@#p1被处决]，但[#2563EB|不会死亡]。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'd1',
        typeId: 'announce',
        text: '昨晚@#p2死亡了，@#p3中毒了。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e3',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p2因@#p1的能力而死亡。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p2因@#p1的能力而复活了。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    expect(res.byPlayerId.get('p1')?.dead).toBe(false)
    expect(res.byPlayerId.get('p2')?.dead).toBe(false)
    expect(res.byPlayerId.get('p3')?.conditions).toEqual([])
  })

  it('supports manual status & shroud overrides while allowing newer log events to re-activate cleanly', () => {
    const base = makeMatch([
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1中毒了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
    ])
    const sync1 = deriveLivePlayerStatuses(base)
    expect(sync1.byPlayerId.get('p1')?.conditions).toEqual(['poisoned'])

    // Manually remove log-derived poison -> suppressed while e1 stays latest for poisoned
    const cleared = removePlayerStatusOverride(base, sync1, 'p1', 'poisoned')
    const afterManualRemove: Match = {
      ...base,
      meta: { playerStatusOverrides: cleared },
    }
    const sync2 = deriveLivePlayerStatuses(afterManualRemove)
    expect(sync2.byPlayerId.get('p1')?.conditions).toEqual([])
    expect(sync2.byPlayerId.get('p1')?.hasManualOverride).toBe(true)

    // Manually toggle death shroud and add custom status
    const withShroud = togglePlayerStatusOverride(
      afterManualRemove,
      sync2,
      'p1',
      'dead',
    )
    const afterShroud: Match = {
      ...afterManualRemove,
      meta: { playerStatusOverrides: withShroud },
    }
    const sync3 = deriveLivePlayerStatuses(afterShroud)
    const withCustom = addPlayerCustomStatusOverride(
      afterShroud,
      sync3,
      'p1',
      '红罗刹',
    )
    const afterCustom: Match = {
      ...afterShroud,
      meta: { playerStatusOverrides: withCustom },
    }
    const sync4 = deriveLivePlayerStatuses(afterCustom)
    expect(sync4.byPlayerId.get('p1')).toEqual({
      dead: true,
      conditions: [],
      customStatuses: ['红罗刹'],
      hasManualOverride: true,
    })

    // A newer night event poisons p1 again -> overridesLogEventId changed -> poison re-activates!
    const withNewPoison: Match = {
      ...afterCustom,
      events: [
        ...afterCustom.events,
        {
          id: 'e2',
          phaseId: 'n2',
          typeId: 'announce',
          text: '@#p1再次中毒了。',
          at: '2026-01-01T00:02:00.000Z',
          payload: {},
        },
      ],
    }
    const sync5 = deriveLivePlayerStatuses(withNewPoison)
    expect(sync5.byPlayerId.get('p1')?.conditions).toEqual(['poisoned'])

    // Reset all manual overrides for p1 -> returns strictly to log-derived state
    const reset = resetPlayerStatusOverrides(withNewPoison, 'p1')
    const afterReset: Match = {
      ...withNewPoison,
      meta: { playerStatusOverrides: reset },
    }
    const sync6 = deriveLivePlayerStatuses(afterReset)
    expect(sync6.byPlayerId.get('p1')).toEqual({
      dead: false,
      conditions: ['poisoned'],
      customStatuses: [],
      hasManualOverride: false,
    })
  })

  it('captures chronological statusBeforeEvent snapshots and formats space-separated status brackets', () => {
    const match = makeMatch([
      {
        id: 'e1-poison',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1中毒了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2-mad',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1疯狂了：自己是@酒鬼。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e3-death',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1死亡了。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4-dead-trigger',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p1选择了@#p2。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'e5-revive',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1复活了。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
      {
        id: 'e6-cure',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1恢复健康了（不再中毒）。',
        at: '2026-01-01T00:06:00.000Z',
        payload: {},
      },
      {
        id: 'e7-after',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1选择了@#p3。',
        at: '2026-01-01T00:07:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)

    const beforeE1 = res.statusBeforeEvent.get('e1-poison')?.get('p1')
    expect(beforeE1?.dead).toBe(false)
    expect(formatPlayerStatusBracket(beforeE1)).toBe('')

    const beforeE2 = res.statusBeforeEvent.get('e2-mad')?.get('p1')
    expect(beforeE2?.dead).toBe(false)
    expect(formatPlayerStatusBracket(beforeE2)).toBe('[中毒]')

    const beforeE3 = res.statusBeforeEvent.get('e3-death')?.get('p1')
    expect(beforeE3?.dead).toBe(false)
    expect(formatPlayerStatusBracket(beforeE3)).toBe('[中毒 疯狂]')

    const beforeE4 = res.statusBeforeEvent.get('e4-dead-trigger')?.get('p1')
    expect(beforeE4?.dead).toBe(true)
    expect(formatPlayerStatusLabels(beforeE4)).toEqual(['中毒', '疯狂'])
    expect(formatPlayerStatusBracket(beforeE4)).toBe('[中毒 疯狂]')

    const beforeE6 = res.statusBeforeEvent.get('e6-cure')?.get('p1')
    expect(beforeE6?.dead).toBe(false)
    expect(formatPlayerStatusBracket(beforeE6)).toBe('[中毒 疯狂]')

    const beforeE7 = res.statusBeforeEvent.get('e7-after')?.get('p1')
    expect(beforeE7?.dead).toBe(false)
    expect(formatPlayerStatusBracket(beforeE7)).toBe('[疯狂]')
  })

  it('syncs cause-attributed statuses, faction/camp groups, multi-player lists, and strictly ignores 【声称】 clauses', () => {
    const match = makeMatch([
      {
        id: 'e-cause-drunk',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1因@#p2的能力而醉酒了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-group-poison',
        phaseId: 'n1',
        typeId: 'announce',
        text: '镇民们（@#p1）中毒了。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-bare-group-mad',
        phaseId: 'n1',
        typeId: 'announce',
        text: '邪恶玩家因@#p1的能力而疯狂了。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e-cause-exec-death',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p2因@#p3的能力而死于处决了。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'e-claimed-fake',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p1【声称】死亡了，@#p1【声称】因@#p2的能力而醉酒了，@#p1【声称】恢复健康了（不再中毒）。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    // p1 stays alive (claimed death ignored), still drunk + poisoned (claimed cure ignored)
    expect(res.byPlayerId.get('p1')).toEqual({
      dead: false,
      conditions: ['poisoned', 'drunk'],
      customStatuses: [],
      hasManualOverride: false,
    })
    // p2 died from execution caused by p3, and got mad as evil player, never drunk from p1's cause
    expect(res.byPlayerId.get('p2')).toEqual({
      dead: true,
      conditions: ['mad'],
      customStatuses: [],
      hasManualOverride: false,
    })
    // p3 (imp = evil player) got mad, did NOT die when causing p2's execution
    expect(res.byPlayerId.get('p3')).toEqual({
      dead: false,
      conditions: ['mad'],
      customStatuses: [],
      hasManualOverride: false,
    })
  })

  it('handles cause-attributed substitute death and no-death without misattributing death', () => {
    const match = makeMatch([
      {
        id: 'e-sub-death',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1因@#p3的能力而代替@#p2死亡了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-no-death',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2因@#p3的能力而不会死亡。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    expect(res.byPlayerId.get('p1')?.dead).toBe(true)
    expect(res.byPlayerId.get('p2')?.dead).toBe(false)
    expect(res.byPlayerId.get('p3')?.dead).toBe(false)
  })
})

describe('deriveLivePlayerStatuses English & mixed-language logs', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('syncs English and mixed-language statuses and formats localized status labels', () => {
    const match = makeMatch([
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p2 poisoned @#p1. @#p1 became charmed.',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p3 became drunk.',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e3',
        phaseId: 'd1',
        typeId: 'custom',
        text: '@#p3 was executed.',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4',
        phaseId: 'n2',
        typeId: 'custom',
        text: '@#p1 is no longer poisoned. @#p1 cleared status "charmed".',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'e5',
        phaseId: 'n2',
        typeId: 'custom',
        text: '@#p3被复活了。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    expect(res.byPlayerId.get('p1')?.conditions).toEqual([])
    expect(res.byPlayerId.get('p1')?.customStatuses).toEqual([])
    expect(res.byPlayerId.get('p3')?.dead).toBe(false)
    expect(res.byPlayerId.get('p3')?.conditions).toEqual(['drunk'])

    expect(formatPlayerStatusLabels(res.byPlayerId.get('p3'), 'en')).toEqual([
      'Drunk',
    ])
    expect(formatPlayerStatusBracket(res.byPlayerId.get('p3'), 'en')).toBe(
      '[Drunk]',
    )
  })

  it('syncs 失能 / No Ability on own ability loss and clears on restore or role change', () => {
    const match = makeMatch([
      {
        id: 'e-lost-own',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p1失去了自身能力。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-preacher',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p2得知了被@#p3选中并失去能力。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-restore',
        phaseId: 'd1',
        typeId: 'custom',
        text: '@#p1恢复了自身能力。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e-role-change',
        phaseId: 'd1',
        typeId: 'custom',
        text: '说书人使@#p2现在是@小恶魔。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    const p1BeforeRestore = res.statusBeforeEvent.get('e-restore')?.get('p1')
    expect(formatPlayerStatusLabels(p1BeforeRestore, 'zh-CN')).toEqual(['失能'])
    expect(formatPlayerStatusLabels(p1BeforeRestore, 'en')).toEqual(['No Ability'])

    const p2BeforeChange = res.statusBeforeEvent.get('e-role-change')?.get('p2')
    expect(p2BeforeChange?.customStatuses).toContain('失能')

    expect(res.byPlayerId.get('p1')?.customStatuses).toEqual([])
    expect(res.byPlayerId.get('p2')?.customStatuses).toEqual([])
  })

  it('handles 因为/由于, role/self causes, passive/active/impersonal kills, negations, claims, and execution typeId fallback', () => {
    const match = makeMatch([
      {
        id: 'e-yinwei',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1因为@#p2的能力死亡了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-youyu',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2由于@#p3的能力，死亡了。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-revive-p2',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p3复活了@#p2。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e-role-cause',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p3因@小恶魔的能力死亡了。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'e-neg-try',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1试图杀死@#p2，但没有死亡。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
      {
        id: 'e-neg-yinwei',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p2因为@#p3的能力不会死亡。',
        at: '2026-01-01T00:06:00.000Z',
        payload: {},
      },
      {
        id: 'e-claim-yinwei',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p2【声称】因为@#p3的能力死亡了。',
        at: '2026-01-01T00:07:00.000Z',
        payload: {},
      },
      {
        id: 'e-active-poison',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1投毒了@#p2。',
        at: '2026-01-01T00:08:00.000Z',
        payload: {},
      },
    ])

    const res = deriveLivePlayerStatuses(match)
    expect(res.byPlayerId.get('p1')?.dead).toBe(true)
    expect(res.byPlayerId.get('p2')?.dead).toBe(false)
    expect(res.byPlayerId.get('p2')?.conditions).toContain('poisoned')
    expect(res.byPlayerId.get('p3')?.dead).toBe(true)

    const passiveAndFallback = makeMatch([
      {
        id: 'p-self-cause',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1因自身能力死亡了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'p-passive-kill',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2被@#p3的能力杀死了。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'p-passive-poison',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p3被@#p1投毒了。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
    ])
    const res2 = deriveLivePlayerStatuses(passiveAndFallback)
    expect(res2.byPlayerId.get('p1')?.dead).toBe(true)
    expect(res2.byPlayerId.get('p2')?.dead).toBe(true)
    expect(res2.byPlayerId.get('p3')?.dead).toBe(false)
    expect(res2.byPlayerId.get('p3')?.conditions).toContain('poisoned')

    const activeKillAndExec = makeMatch([
      {
        id: 'a-kill',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2杀死了@#p1。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'a-impersonal-exec',
        phaseId: 'd1',
        typeId: 'announce',
        text: '今日处决了@#p2。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'a-exec-fallback',
        phaseId: 'd1',
        typeId: 'execution',
        text: '处决结算',
        targetPlayerIds: ['p3'],
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
    ])
    const res3 = deriveLivePlayerStatuses(activeKillAndExec)
    expect(res3.byPlayerId.get('p1')?.dead).toBe(true)
    expect(res3.byPlayerId.get('p2')?.dead).toBe(true)
    expect(res3.byPlayerId.get('p3')?.dead).toBe(true)
  })

  it('parses new 【XX】 custom status gain/release phrases, legacy release, EN equivalents, isolates 【声称】, and registers colors', () => {
    const match = makeMatch([
      {
        id: 'e-gain-hanged',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p1获得状态：【倒吊人】。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-gain-legacy-shield',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p2获得状态：【保护】。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-claim-fake-status',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p1【声称】获得状态：【假状态】。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e-gain-en',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p3 gained status: [Marked].',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ])

    const active = deriveLivePlayerStatuses(match)
    expect(active.byPlayerId.get('p1')?.customStatuses).toEqual(['倒吊人'])
    expect(active.byPlayerId.get('p2')?.customStatuses).toEqual(['保护'])
    expect(active.byPlayerId.get('p3')?.customStatuses).toEqual(['Marked'])
    expect(active.customStatusColors.has('倒吊人')).toBe(true)
    expect(active.customStatusColors.has('保护')).toBe(true)
    expect(active.customStatusColors.has('Marked')).toBe(true)
    expect(active.customStatusColors.has('假状态')).toBe(false)

    const afterRelease = makeMatch([
      ...match.events,
      {
        id: 'e-rel-hanged',
        phaseId: 'd1',
        typeId: 'custom',
        text: '@#p1解除状态：【倒吊人】。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
      {
        id: 'e-rel-legacy',
        phaseId: 'd1',
        typeId: 'custom',
        text: '@#p2解除「保护」状态。',
        at: '2026-01-01T00:06:00.000Z',
        payload: {},
      },
      {
        id: 'e-rel-en',
        phaseId: 'd1',
        typeId: 'custom',
        text: '@#p3 cleared status: [Marked].',
        at: '2026-01-01T00:07:00.000Z',
        payload: {},
      },
    ])

    const released = deriveLivePlayerStatuses(afterRelease)
    expect(released.byPlayerId.get('p1')?.customStatuses).toEqual([])
    expect(released.byPlayerId.get('p2')?.customStatuses).toEqual([])
    expect(released.byPlayerId.get('p3')?.customStatuses).toEqual([])
  })

  it('syncs setup poisoned/drunk statuses from plain Chinese and English text without statusApply', () => {
    const match = makeMatch([
      {
        id: 'e-nd-zh',
        phaseId: 'n1',
        typeId: 'announce',
        text: '受@#p1能力影响，邻近的两名镇民@#p2和@#p3开局中毒。',
        at: '2026-01-01T00:00:00.000Z',
        payload: {},
      },
      {
        id: 'e-vi-zh',
        phaseId: 'n1',
        typeId: 'announce',
        text: '场上存在多名村夫，@#p1为开局醉酒的村夫。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e-claim-neg',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p3【声称】开局中毒。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e-claim-neg-2',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1【声称】开局中毒。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
    ])
    const zhSync = deriveLivePlayerStatuses(match)
    expect(zhSync.byPlayerId.get('p2')?.conditions).toContain('poisoned')
    expect(zhSync.byPlayerId.get('p3')?.conditions).toContain('poisoned')
    expect(zhSync.byPlayerId.get('p1')?.conditions).toContain('drunk')
    expect(zhSync.byPlayerId.get('p1')?.conditions).not.toContain('poisoned')

    const enMatch = makeMatch([
      {
        id: 'e-nd-en',
        phaseId: 'n1',
        typeId: 'announce',
        text: 'Due to @#p1, the 2 nearest Townsfolk neighbors @#p2 and @#p3 start poisoned.',
        at: '2026-01-01T00:00:00.000Z',
        payload: {},
      },
      {
        id: 'e-vi-en',
        phaseId: 'n1',
        typeId: 'announce',
        text: 'With multiple Village Idiots in play, @#p1 starts drunk.',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
    ])
    const enSync = deriveLivePlayerStatuses(enMatch)
    expect(enSync.byPlayerId.get('p2')?.conditions).toContain('poisoned')
    expect(enSync.byPlayerId.get('p3')?.conditions).toContain('poisoned')
    expect(enSync.byPlayerId.get('p1')?.conditions).toContain('drunk')
  })
})
