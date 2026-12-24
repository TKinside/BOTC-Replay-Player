import { describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import {
  countMatchStatuses,
  extractLatestLogPreview,
  filterMatches,
  groupMatchesForArchive,
  isMatchFinished,
  resolveCurrentPhaseLabel,
} from './matchListUtils'

function makeMatch(overrides: Partial<Match> = {}): Match {
  return {
    id: overrides.id ?? 'm-1',
    schemaVersion: 1,
    title: overrides.title ?? '暗流夜谈',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    perspective: 'storyteller-omniscient',
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: true,
    },
    script: overrides.script ?? {
      id: 'tb',
      origin: { kind: 'official-library', editionId: 'tb' },
      name: '暗流涌动',
      roles: [
        { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
        { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
      ],
    },
    players: overrides.players ?? [
      { id: 'p1', seatIndex: 0, name: '川流', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '阿明', roleId: 'washerwoman', cognitiveOverrideRoleId: 'drunk' },
      { id: 'p3', seatIndex: 2, name: '老王', roleId: 'imp' },
    ],
    phases: overrides.phases ?? [
      { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
      { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
    ],
    events: overrides.events ?? [],
    outcome: overrides.outcome,
    meta: overrides.meta,
  }
}

describe('matchListUtils', () => {
  it('classifies ongoing vs finished matches including manual overrides', () => {
    const ongoing = makeMatch({ id: 'm-ongoing' })
    const goodWon = makeMatch({
      id: 'm-good',
      events: [
        {
          id: 'e1',
          phaseId: 'ph-d1',
          typeId: 'custom',
          payload: {},
          text: '游戏结束，善良阵营获胜。',
          at: '2026-12-01T11:00:00.000Z',
        },
      ],
    })
    const manualDraw = makeMatch({
      id: 'm-draw',
      outcome: { winner: 'other', note: '平局' },
      meta: { outcomeSource: 'manual' },
    })
    const manualOngoing = makeMatch({
      id: 'm-manual-ongoing',
      outcome: { winner: 'unset' },
      meta: { outcomeSource: 'manual' },
      events: [
        {
          id: 'e2',
          phaseId: 'ph-d1',
          typeId: 'custom',
          payload: {},
          text: '善良阵营获胜。',
          at: '2026-12-01T11:00:00.000Z',
        },
      ],
    })

    expect(isMatchFinished(ongoing)).toBe(false)
    expect(isMatchFinished(goodWon)).toBe(true)
    expect(isMatchFinished(manualDraw)).toBe(true)
    expect(isMatchFinished(manualOngoing)).toBe(false)

    expect(
      countMatchStatuses([ongoing, goodWon, manualDraw, manualOngoing]),
    ).toEqual({ all: 4, ongoing: 2, finished: 2 })
  })

  it('filters matches by status bucket and query (title, script, player, role)', () => {
    const m1 = makeMatch({ id: 'm1', title: '周五全员猪忆' })
    const m2 = makeMatch({
      id: 'm2',
      title: '周六暗流',
      script: {
        id: 'bmr',
        origin: { kind: 'townsquare-json' },
        name: '黯月初升',
        roles: [{ id: 'grandmother', name: '祖母', faction: 'townsfolk', source: 'official' }],
      },
      players: [{ id: 'p9', seatIndex: 0, name: '小七', roleId: 'grandmother' }],
      outcome: { winner: 'evil' },
      meta: { outcomeSource: 'manual' },
    })

    expect(filterMatches([m1, m2], '', 'ongoing').map((m) => m.id)).toEqual(['m1'])
    expect(filterMatches([m1, m2], '', 'finished').map((m) => m.id)).toEqual(['m2'])
    expect(filterMatches([m1, m2], '猪忆', 'all').map((m) => m.id)).toEqual(['m1'])
    expect(filterMatches([m1, m2], '黯月', 'all').map((m) => m.id)).toEqual(['m2'])
    expect(filterMatches([m1, m2], '川流', 'all').map((m) => m.id)).toEqual(['m1'])
    expect(filterMatches([m1, m2], '酒鬼', 'all').map((m) => m.id)).toEqual(['m1'])
    expect(filterMatches([m1, m2], '祖母', 'finished').map((m) => m.id)).toEqual(['m2'])
    expect(filterMatches([m1, m2], '祖母', 'ongoing')).toEqual([])
  })

  it('resolves latest populated phase label or falls back to final phase', () => {
    const empty = makeMatch()
    expect(resolveCurrentPhaseLabel(empty)).toBe('第 1 天')

    const populated = makeMatch({
      events: [
        {
          id: 'e1',
          phaseId: 'ph-n1',
          typeId: 'custom',
          payload: {},
          text: '首夜记录。',
          at: '2026-12-01T10:30:00.000Z',
        },
      ],
    })
    expect(resolveCurrentPhaseLabel(populated)).toBe('第 1 夜')
  })

  it('extracts plain log preview without tokens or color wrappers and truncates cleanly', () => {
    const m = makeMatch({
      events: [
        {
          id: 'e1',
          phaseId: 'ph-n1',
          typeId: 'custom',
          payload: {},
          text: '@#p2 [#DC2626|被投毒了]，得知 @#p1 是 @洗衣妇 。',
          at: '2026-12-01T10:30:00.000Z',
        },
      ],
    })
    const preview = extractLatestLogPreview(m)
    expect(preview).toBe('阿明(洗衣妇/酒鬼) 被投毒了，得知 川流(洗衣妇) 是 洗衣妇 。')
    expect(preview).not.toContain('@#p')
    expect(preview).not.toContain('[#DC2626|')

    const truncated = extractLatestLogPreview(m, 12)
    expect(truncated?.length).toBe(12)
    expect(truncated?.endsWith('…')).toBe(true)

    const imgOnly = makeMatch({
      events: [
        {
          id: 'e-img',
          phaseId: 'ph-d1',
          typeId: 'custom',
          payload: {},
          text: '   ',
          images: [
            { id: 'img-1', dataUrl: 'data:image/png;base64,AAA', width: 100, height: 100 },
          ],
          at: '2026-12-01T10:40:00.000Z',
        },
      ],
    })
    expect(extractLatestLogPreview(imgOnly)).toBe('［附图记录］')
    expect(extractLatestLogPreview(makeMatch())).toBeNull()
  })

  it('groups matches into archive drawers by script and by month', () => {
    const tbGood = makeMatch({
      id: 'g-tb-1',
      title: '暗流一局',
      outcome: { winner: 'good' },
      meta: { outcomeSource: 'manual' },
    })
    tbGood.updatedAt = '2026-12-10T10:00:00.000Z'

    const tbEvil = makeMatch({
      id: 'g-tb-2',
      title: '暗流二局',
      outcome: { winner: 'evil' },
      meta: { outcomeSource: 'manual' },
    })
    tbEvil.updatedAt = '2026-11-20T10:00:00.000Z'

    const bmrOngoing = makeMatch({
      id: 'g-bmr-1',
      title: '黯月一局',
      script: {
        id: 'bmr',
        origin: { kind: 'official-library', editionId: 'bmr' },
        name: '黯月初升',
        roles: [
          {
            id: 'grandmother',
            name: '祖母',
            faction: 'townsfolk',
            source: 'official',
          },
        ],
      },
    })
    bmrOngoing.updatedAt = '2026-12-22T12:00:00.000Z'

    const byScript = groupMatchesForArchive(
      [tbEvil, tbGood, bmrOngoing],
      'script',
      'zh-CN',
    )
    expect(byScript.map((g) => g.label)).toEqual(['黯月初升', '暗流涌动'])
    expect(byScript[0]).toMatchObject({
      editionId: 'bmr',
      goodWins: 0,
      evilWins: 0,
      ongoingCount: 1,
      outcomeDots: ['ongoing'],
    })
    expect(byScript[1]).toMatchObject({
      editionId: 'tb',
      goodWins: 1,
      evilWins: 1,
      ongoingCount: 0,
      outcomeDots: ['good', 'evil'],
    })
    expect(byScript[1]?.matches.map((m) => m.id)).toEqual(['g-tb-1', 'g-tb-2'])

    const byMonthZh = groupMatchesForArchive(
      [tbEvil, tbGood, bmrOngoing],
      'month',
      'zh-CN',
    )
    expect(byMonthZh.map((g) => g.key)).toEqual(['2026-12', '2026-11'])
    expect(byMonthZh.map((g) => g.label)).toEqual(['2026 年 12 月', '2026 年 11 月'])

    const byMonthEn = groupMatchesForArchive(
      [tbEvil, tbGood, bmrOngoing],
      'month',
      'en',
    )
    expect(byMonthEn.map((g) => g.label)).toEqual(['Dec 2026', 'Nov 2026'])
  })
})
