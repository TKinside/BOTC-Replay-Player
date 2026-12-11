import { describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import {
  countMatchStatuses,
  extractLatestLogPreview,
  filterMatches,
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
})
