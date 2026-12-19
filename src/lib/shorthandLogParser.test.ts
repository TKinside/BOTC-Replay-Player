import { afterEach, describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { createEmptyMatch } from '@/application/createEmptyMatch'
import type { Match } from '@/domain'
import { setAppLocale } from '@/i18n'
import { deriveLivePlayerStatuses } from './playerStatusSync'
import { derivePlayerTimeline } from './playerTimeline'
import { parseShorthandLogInput } from './shorthandLogParser'

function makeTestMatch(): Match {
  const base = createEmptyMatch({
    title: '速记测试局',
    script: officialRoleLibrary.buildTroubleBrewingSnapshot(),
  })
  return {
    ...base,
    players: [
      { id: 'p1', seatIndex: 0, name: '小明', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小红', roleId: 'poisoner' },
      { id: 'p3', seatIndex: 2, name: '小刚', roleId: 'fortuneteller' },
      { id: 'p4', seatIndex: 3, name: '小美', roleId: 'empath' },
      { id: 'p5', seatIndex: 4, name: '小李', roleId: 'chef' },
      { id: 'p6', seatIndex: 5, name: '大壮', roleId: 'imp' },
    ],
  }
}

describe('shorthandLogParser', () => {
  it('parses quick phase and report commands', () => {
    const match = makeTestMatch()
    expect(parseShorthandLogInput('/昨夜', match)).toEqual({
      kind: 'command',
      command: 'last-night-death-revive',
      summary: '快捷生成：昨夜死活汇报',
    })
    expect(parseShorthandLogInput('昨夜死活', match)).toEqual({
      kind: 'command',
      command: 'last-night-death-revive',
      summary: '快捷生成：昨夜死活汇报',
    })
    expect(parseShorthandLogInput('今日投票', match)).toEqual({
      kind: 'command',
      command: 'today-votes',
      summary: '快捷打开：今日投票统计',
    })
    expect(parseShorthandLogInput('/下一阶段', match)).toEqual({
      kind: 'command',
      command: 'advance-phase',
      summary: '快捷执行：进入下一阶段',
    })
  })

  it('parses terse desktop choose + learn and side-effect shorthands cleanly', () => {
    const match = makeTestMatch()

    const ft = parseShorthandLogInput('3 选 5 6 是', match)
    expect(ft?.kind).toBe('event')
    if (ft?.kind === 'event') {
      expect(ft.text).toBe('@#p3选择了@#p5、@#p6，得知了：「是」。')
      expect(ft.actorPlayerIds).toEqual(['p3'])
      expect(ft.targetPlayerIds).toEqual(['p5', 'p6'])
    }

    const ftNum = parseShorthandLogInput('3 选 5 6 得知 1', match)
    expect(ftNum?.kind).toBe('event')
    if (ftNum?.kind === 'event') {
      expect(ftNum.text).toBe('@#p3选择了@#p5、@#p6，得知了一个数字：1。')
    }

    const poison = parseShorthandLogInput('2 毒 5', match)
    expect(poison?.kind).toBe('event')
    if (poison?.kind === 'event') {
      expect(poison.text).toBe('@#p2选择了@#p5，@#p5中毒了。')
      expect(poison.actorPlayerIds).toEqual(['p2'])
      expect(poison.targetPlayerIds).toEqual(['p5'])

      const withPoison: Match = {
        ...match,
        events: [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: match.phases[0]!.id,
            at: match.createdAt,
            text: poison.text,
            actorPlayerIds: poison.actorPlayerIds,
            targetPlayerIds: poison.targetPlayerIds,
            payload: poison.payload ?? {},
          },
        ],
      }
      const sync = deriveLivePlayerStatuses(withPoison)
      expect(sync.byPlayerId.get('p5')?.conditions).toContain('poisoned')
    }
  })

  it('parses Chinese voice-IME nominations, negative votes, and voter records', () => {
    const match = makeTestMatch()

    const voiceNom = parseShorthandLogInput('三号提名五号四票', match)
    expect(voiceNom?.kind).toBe('event')
    if (voiceNom?.kind === 'event') {
      expect(voiceNom.text).toBe('@#p3提名了@#p5（4票）。')
      expect(voiceNom.actorPlayerIds).toEqual(['p3'])
      expect(voiceNom.targetPlayerIds).toEqual(['p5'])
    }

    const negNom = parseShorthandLogInput('3 提 5 -1票', match)
    expect(negNom?.kind).toBe('event')
    if (negNom?.kind === 'event') {
      expect(negNom.text).toBe('@#p3提名了@#p5（-1票）。')
    }

    const withVotersShow = parseShorthandLogInput('3 提 5 3票 1 2 6', match, {
      nominateVoterMode: 'show',
    })
    expect(withVotersShow?.kind).toBe('event')
    if (withVotersShow?.kind === 'event') {
      expect(withVotersShow.text).toBe(
        '@#p3提名了@#p5（3票，投票：@#p1、@#p2、@#p6）。',
      )
      expect(withVotersShow.payload?.voteRecords).toEqual([
        {
          voterIds: ['p1', 'p2', 'p6'],
          nomineeId: 'p5',
          votes: 3,
          hiddenInText: false,
        },
      ])
    }

    const withVotersStatsOnly = parseShorthandLogInput(
      '三号提名五号三票一二六',
      match,
      { nominateVoterMode: 'none' },
    )
    expect(withVotersStatsOnly?.kind).toBe('event')
    if (withVotersStatsOnly?.kind === 'event') {
      expect(withVotersStatsOnly.text).toBe('@#p3提名了@#p5（3票）。')
      expect(withVotersStatsOnly.payload?.voteRecords).toEqual([
        {
          voterIds: ['p1', 'p2', 'p6'],
          nomineeId: 'p5',
          votes: 3,
          hiddenInText: true,
        },
      ])
    }
  })

  it('parses claim, role/alignment change, gain-ability, and death/status syncing with timeline', () => {
    const match = makeTestMatch()
    const phaseId = match.phases[0]!.id

    const claim = parseShorthandLogInput('3 跳 洗衣妇', match)
    const change = parseShorthandLogInput('5 变 小恶魔', match)
    const align = parseShorthandLogInput('4 转邪恶', match)
    const gain = parseShorthandLogInput('6 获能 厨师', match)
    const exec = parseShorthandLogInput('五号被处决', match)
    const cure = parseShorthandLogInput('5 解毒', match)

    expect(claim?.kind === 'event' && claim.text).toBe(
      '@#p3声称自己是@洗衣妇。',
    )
    expect(change?.kind === 'event' && change.text).toBe('@#p5现在是@小恶魔。')
    expect(align?.kind === 'event' && align.text).toBe('@#p4现在是邪恶阵营。')
    expect(gain?.kind === 'event' && gain.text).toBe(
      '@#p6获得了@厨师的能力。',
    )
    expect(exec?.kind === 'event' && exec.text).toBe('@#p5被处决了。')
    expect(cure?.kind === 'event' && cure.text).toBe(
      '@#p5恢复健康了（不再中毒）。',
    )

    const events = [claim, change, align, gain, exec].map((res, idx) => {
      if (!res || res.kind !== 'event') throw new Error('expected event')
      return {
        id: `ev-${idx}`,
        typeId: 'custom',
        phaseId,
        at: match.createdAt,
        text: res.text,
        actorPlayerIds: res.actorPlayerIds,
        targetPlayerIds: res.targetPlayerIds,
        payload: res.payload ?? {},
      }
    })

    const nextMatch: Match = { ...match, events }
    const timeline = derivePlayerTimeline(nextMatch)
    const status = deriveLivePlayerStatuses(nextMatch, timeline)

    expect(
      timeline.latestPlayers.find((p) => p.id === 'p3')?.claimedRoles?.map((r) => r.roleId),
    ).toEqual(['washerwoman'])
    expect(timeline.latestPlayers.find((p) => p.id === 'p5')?.roleId).toBe(
      'imp',
    )
    expect(timeline.latestPlayers.find((p) => p.id === 'p4')?.alignment).toBe(
      'evil',
    )
    expect(
      timeline.latestPlayers.find((p) => p.id === 'p6')?.gainedAbilities?.[0],
    ).toEqual({
      kind: 'role',
      roleId: 'chef',
      roleName: '厨师',
    })
    expect(status.byPlayerId.get('p5')?.dead).toBe(true)
  })

  it('never blocks unmatched text and falls back to custom text with seat mention resolution', () => {
    const match = makeTestMatch()
    const res = parseShorthandLogInput('三号私聊5号说自己不是恶魔', match)
    expect(res?.kind).toBe('event')
    if (res?.kind === 'event') {
      expect(res.matchedKind).toBe('custom-fallback')
      expect(res.text).toBe('@#p3私聊@#p5说自己不是恶魔。')
    }
  })
})

describe('shorthandLogParser English support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('parses English quick commands and shorthand actions cleanly under locale en', () => {
    setAppLocale('en', { persist: false })
    const base = createEmptyMatch({
      title: 'EN Shorthand Test',
      script: officialRoleLibrary.buildTroubleBrewingSnapshot('en'),
    })
    const match: Match = {
      ...base,
      players: [
        { id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'poisoner' },
        { id: 'p3', seatIndex: 2, name: 'Carol', roleId: 'fortuneteller' },
        { id: 'p4', seatIndex: 3, name: 'Dave', roleId: 'empath' },
        { id: 'p5', seatIndex: 4, name: 'Eve', roleId: 'chef' },
        { id: 'p6', seatIndex: 5, name: 'Frank', roleId: 'imp' },
      ],
    }

    expect(parseShorthandLogInput('/lastnight', match)?.kind).toBe('command')
    expect(parseShorthandLogInput('/next', match)?.kind).toBe('command')

    const ft = parseShorthandLogInput('3 choose 5 6 yes', match)
    expect(ft?.kind).toBe('event')
    if (ft?.kind === 'event') {
      expect(ft.actorPlayerIds).toEqual(['p3'])
      expect(ft.targetPlayerIds).toEqual(['p5', 'p6'])
      expect(ft.text).toContain('chose')
      expect(ft.text).toContain('Yes')
    }

    const poison = parseShorthandLogInput('2 poison 5', match)
    expect(poison?.kind).toBe('event')
    if (poison?.kind === 'event') {
      const sync = deriveLivePlayerStatuses({
        ...match,
        events: [
          {
            id: 'e1',
            typeId: 'custom',
            phaseId: match.phases[0]!.id,
            at: match.createdAt,
            text: poison.text,
            actorPlayerIds: poison.actorPlayerIds,
            targetPlayerIds: poison.targetPlayerIds,
            payload: poison.payload ?? {},
          },
        ],
      })
      expect(sync.byPlayerId.get('p5')?.conditions).toContain('poisoned')
    }

    const claim = parseShorthandLogInput('3 claim Washerwoman', match)
    expect(claim?.kind).toBe('event')
    if (claim?.kind === 'event') {
      expect(claim.text).toContain('@Washerwoman')
    }

    const win = parseShorthandLogInput('good wins', match)
    expect(win?.kind).toBe('event')
    if (win?.kind === 'event') {
      expect(win.text).toContain('Good team wins')
    }
  })

  it('supports #player mentions (and legacy &player) without corrupting @#id tokens', () => {
    const match = makeTestMatch()
    match.players[0] = { ...match.players[0]!, name: 'p1' }

    const hashDeath = parseShorthandLogInput('#小红 死了', match)
    expect(hashDeath?.kind).toBe('event')
    if (hashDeath?.kind === 'event') {
      expect(hashDeath.actorPlayerIds).toEqual(['p2'])
      expect(hashDeath.text).toContain('@#p2')
    }

    const hashFallback = parseShorthandLogInput('注意 #小红 与 @#p1 的发言', match)
    expect(hashFallback?.kind).toBe('event')
    if (hashFallback?.kind === 'event') {
      expect(hashFallback.text).toContain('@#p2')
      expect(hashFallback.text).toContain('@#p1')
      expect(hashFallback.text).not.toContain('@@#p1')
    }

    const legacyFallback = parseShorthandLogInput('注意 &小红', match)
    expect(legacyFallback?.kind).toBe('event')
    if (legacyFallback?.kind === 'event') {
      expect(legacyFallback.text).toContain('@#p2')
    }
  })

  it('auto-detects Fang Gu killing an Outsider (until global jump used or actor impaired)', () => {
    const base = createEmptyMatch({
      title: '方古速记测试',
      script: officialRoleLibrary.buildEditionSnapshot('snv'),
    })
    const match: Match = {
      ...base,
      players: [
        { id: 'p1', seatIndex: 0, name: '1号', roleId: 'fanggu' },
        { id: 'p2', seatIndex: 1, name: '2号', roleId: 'clockmaker' },
        { id: 'p3', seatIndex: 2, name: '3号', roleId: 'mutant' },
        { id: 'p4', seatIndex: 3, name: '4号', roleId: 'sweetheart' },
      ],
    }

    // 1. Killing non-Outsider -> normal kill
    const killTownsfolk = parseShorthandLogInput('1 杀 2', match)
    expect(killTownsfolk?.kind).toBe('event')
    if (killTownsfolk?.kind === 'event') {
      expect(killTownsfolk.text).toBe('@#p1选择了@#p2，@#p2死亡了。')
      expect(killTownsfolk.payload?.fangGuJump).toBeUndefined()
    }

    // 2. Killing Outsider when unused -> Fang Gu Jump
    const jump = parseShorthandLogInput('1 杀 3', match)
    expect(jump?.kind).toBe('event')
    if (jump?.kind === 'event') {
      expect(jump.text).toBe(
        '@#p1选择了@#p3，@#p3现在是邪恶阵营的@方古，@#p1代替@#p3死亡了。',
      )
      expect(jump.payload?.fangGuJump).toBe(true)
    }

    // 3. After conversion occurred, new Fang Gu (p3) killing 2nd Outsider (p4) -> normal kill
    const afterJumpMatch: Match = {
      ...match,
      events: [
        {
          id: 'ev-jump',
          typeId: 'announce',
          phaseId: match.phases[0]!.id,
          at: match.createdAt,
          actorPlayerIds: ['p1'],
          targetPlayerIds: ['p3'],
          payload: { fangGuJump: true },
          text: '@#p1选择了@#p3，@#p3现在是邪恶阵营的@方古，@#p1代替@#p3死亡了。',
        },
      ],
    }
    const postTimeline = derivePlayerTimeline(afterJumpMatch)
    const killSecondOutsider = parseShorthandLogInput('3 杀 4', afterJumpMatch, {
      phaseId: afterJumpMatch.phases[0]!.id,
      effectivePlayers: postTimeline.latestPlayers,
      timeline: postTimeline,
    })
    expect(killSecondOutsider?.kind).toBe('event')
    if (killSecondOutsider?.kind === 'event') {
      expect(killSecondOutsider.text).toBe('@#p3选择了@#p4，@#p4死亡了。')
      expect(killSecondOutsider.payload?.fangGuJump).toBeUndefined()
      expect(killSecondOutsider.summary).toContain('方古转化已用')
    }

    // 4. Poisoned Fang Gu killing Outsider -> normal kill (no automatic jump)
    const poisonedMatch: Match = {
      ...match,
      events: [
        {
          id: 'ev-poison',
          typeId: 'announce',
          phaseId: match.phases[0]!.id,
          at: match.createdAt,
          payload: {},
          text: '@#p1中毒了。',
        },
      ],
    }
    const poisonedSync = deriveLivePlayerStatuses(poisonedMatch)
    const poisonedKill = parseShorthandLogInput('1 杀 3', poisonedMatch, {
      liveStatusSync: poisonedSync,
    })
    expect(poisonedKill?.kind).toBe('event')
    if (poisonedKill?.kind === 'event') {
      expect(poisonedKill.payload?.fangGuJump).toBeUndefined()
    }
  })

  it('parses cognitive-override role change and lose/restore ability shorthand', () => {
    const match = makeTestMatch()
    const overrideRes = parseShorthandLogInput('1 变 酒鬼(以为洗衣妇)', match)
    expect(overrideRes?.kind).toBe('event')
    if (overrideRes?.kind === 'event') {
      expect(overrideRes.matchedKind).toBe('role-change')
      expect(overrideRes.text).toBe('@#p1现在是@酒鬼（以为自己是@洗衣妇）。')
      expect(overrideRes.shorthandMeta).toEqual({
        kind: 'role-change',
        actorId: 'p1',
        roleId: 'washerwoman',
        overrideRoleId: 'drunk',
      })
    }

    const loseRole = parseShorthandLogInput('1 失去 投毒者能力', match)
    expect(loseRole?.kind).toBe('event')
    if (loseRole?.kind === 'event') {
      expect(loseRole.matchedKind).toBe('lose-ability')
      expect(loseRole.text).toBe('@#p1失去了@投毒者的能力。')
    }

    const loseAll = parseShorthandLogInput('1 失去全部额外能力', match)
    expect(loseAll?.kind).toBe('event')
    if (loseAll?.kind === 'event') {
      expect(loseAll.text).toBe('@#p1失去了所有额外能力。')
    }

    const loseOwn = parseShorthandLogInput('1 失能', match)
    expect(loseOwn?.kind).toBe('event')
    if (loseOwn?.kind === 'event') {
      expect(loseOwn.text).toBe('@#p1失去了自身能力。')
    }

    const restoreOwn = parseShorthandLogInput('1 恢复能力', match)
    expect(restoreOwn?.kind).toBe('event')
    if (restoreOwn?.kind === 'event') {
      expect(restoreOwn.text).toBe('@#p1恢复了自身能力。')
    }
  })
})
