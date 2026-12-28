import { describe, expect, it } from 'vitest'
import {
  PLAYER_AWARDS_META_KEY,
  type Match,
  type RoleDef,
} from '@/domain'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { buildSampleMatch } from './sampleMatch'
import {
  buildMatchSummary,
  computeHomeCareerSummary,
} from './matchSummary'

const TEST_ROLES: RoleDef[] = [
  { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
  { id: 'fortuneteller', name: '占卜师', faction: 'townsfolk', source: 'official' },
  { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
]

function makeMatch(partial: Partial<Match> = {}): Match {
  return {
    schemaVersion: 1,
    id: 'm-1',
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-01T12:00:00.000Z',
    title: '周五暗流局',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      version: 'v1.2',
      logoUrl: 'https://example.com/tb.png',
      roles: TEST_ROLES,
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: true,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿文', roleId: 'washerwoman' },
      {
        id: 'p2',
        seatIndex: 1,
        name: '青栀',
        roleId: 'fortuneteller',
        cognitiveOverrideRoleId: 'drunk',
      },
      { id: 'p3', seatIndex: 2, name: '寒山', roleId: 'imp' },
    ],
    phases: [
      { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
      { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
    ],
    events: [
      {
        id: 'ev-1',
        typeId: 'custom',
        phaseId: 'ph-n1',
        at: '2026-04-01T10:05:00.000Z',
        payload: {},
        text: '@#p1 查看了 @#p2，得知 [#DC2626|红字测试] @imp 。',
      },
    ],
    perspective: 'storyteller-omniscient',
    ...partial,
  }
}

describe('matchSummary', () => {
  it('builds a lightweight summary without events, images, or full script roles', () => {
    const match = makeMatch({
      outcome: { winner: 'good' },
      meta: {
        [PLAYER_AWARDS_META_KEY]: [
          {
            awardId: 'mvp',
            playerId: 'p1',
            snapshotName: '最佳好人',
            snapshotTone: 'brass',
            snapshotIcon: 'crown',
            note: '首夜锁定恶魔',
            grantedAt: '2026-04-01T12:00:00.000Z',
          },
        ],
      },
    })

    const summary = buildMatchSummary(match)
    expect(summary.id).toBe('m-1')
    expect(summary.title).toBe('周五暗流局')
    expect(summary.scriptId).toBe('tb')
    expect(summary.scriptEditionId).toBe('tb')
    expect(summary.scriptNameZh).toBe('暗流涌动')
    expect(summary.scriptNameEn).toBe('Trouble Brewing')
    expect(summary.scriptVersion).toBe('v1.2')
    expect(summary.scriptLogoUrl).toBe('https://example.com/tb.png')
    expect(summary.playerCount).toBe(3)
    expect(summary.assignedSeatCount).toBe(3)
    expect(summary.eventCount).toBe(1)
    expect(summary.hasEvents).toBe(true)
    expect(summary.nightCount).toBe(1)
    expect(summary.dayCount).toBe(1)
    expect(summary.currentPhaseKind).toBe('night')
    expect(summary.currentPhaseIndex).toBe(1)
    expect(summary.outcomeKind).toBe('good')
    expect(summary.winner).toBe('good')
    expect(summary.isFinished).toBe(true)
    expect(summary.isSample).toBe(false)

    // Latest log strips inline color markup and expands @#player / @role tokens
    expect(summary.latestLogPreview).toContain('阿文(洗衣妇)')
    expect(summary.latestLogPreview).toContain('青栀(占卜师/酒鬼)')
    expect(summary.latestLogPreview).toContain('红字测试')
    expect(summary.latestLogPreview).not.toContain('[#DC2626|')
    expect(summary.latestLogPreview).not.toContain('@#p1')

    // Cognitive override preserved on seat preview and indexed in searchText
    const p2Seat = summary.seatRolePreviews.find((s) => s.playerId === 'p2')
    expect(p2Seat?.role.id).toBe('fortuneteller')
    expect(p2Seat?.cognitiveOverrideRole?.id).toBe('drunk')
    expect(summary.searchText).toContain('酒鬼')
    expect(summary.searchText).toContain('drunk')
    expect(summary.searchText).toContain('trouble brewing')

    // Award entries projected cleanly
    expect(summary.awardEntries).toHaveLength(1)
    expect(summary.awardEntries[0]).toMatchObject({
      awardId: 'mvp',
      playerId: 'p1',
      playerName: '阿文',
      seatNumber: 1,
      snapshotName: '最佳好人',
      snapshotTone: 'brass',
      snapshotIcon: 'crown',
      note: '首夜锁定恶魔',
    })

    // Ensure heavy arrays are absent
    expect('events' in summary).toBe(false)
    expect('script' in summary).toBe(false)
  })

  it('handles empty match with no players, phases, or events', () => {
    const empty = makeMatch({
      id: 'm-empty',
      title: undefined,
      players: [],
      phases: [],
      events: [],
      outcome: undefined,
    })

    const summary = buildMatchSummary(empty)
    expect(summary.playerCount).toBe(0)
    expect(summary.assignedSeatCount).toBe(0)
    expect(summary.eventCount).toBe(0)
    expect(summary.hasEvents).toBe(false)
    expect(summary.currentPhaseKind).toBe('setup')
    expect(summary.currentPhaseIndex).toBe(0)
    expect(summary.outcomeKind).toBe('ongoing')
    expect(summary.winner).toBeNull()
    expect(summary.isFinished).toBe(false)
    expect(summary.latestLogPreview).toBeNull()
    expect(summary.latestLogIsImageOnly).toBe(false)
    expect(summary.seatRolePreviews).toEqual([])
    expect(summary.awardEntries).toEqual([])
  })

  it('marks sample match and detects image-only latest event', () => {
    const sample = buildSampleMatch({
      script: officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN'),
      locale: 'zh-CN',
      id: 'sample-1',
      now: '2026-04-02T10:00:00.000Z',
    })
    const sampleSummary = buildMatchSummary(sample)
    expect(sampleSummary.isSample).toBe(true)
    expect(sampleSummary.outcomeKind).toBe('good')
    expect(sampleSummary.playerCount).toBe(8)

    const imgOnlyMatch = makeMatch({
      id: 'm-img',
      events: [
        {
          id: 'ev-img',
          typeId: 'custom',
          phaseId: 'ph-n1',
          at: '2026-04-01T10:05:00.000Z',
          payload: {},
          text: '',
          images: [
            {
              id: 'img-1',
              dataUrl: 'data:image/webp;base64,AAAA',
              width: 100,
              height: 100,
            },
          ],
        },
      ],
    })
    const imgSummary = buildMatchSummary(imgOnlyMatch)
    expect(imgSummary.latestLogPreview).toBeNull()
    expect(imgSummary.latestLogIsImageOnly).toBe(true)
  })

  it('computes Home career summary excluding sample matches and merging player aliases', () => {
    const sample = buildSampleMatch({
      script: officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN'),
      locale: 'zh-CN',
      id: 'sample-ignore',
    })
    const mGood = makeMatch({
      id: 'm-good',
      outcome: { winner: 'good' },
      players: [
        { id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'imp' },
      ],
    })
    const mEvil = makeMatch({
      id: 'm-evil',
      script: {
        origin: { kind: 'official-library', editionId: 'snv' },
        id: 'snv',
        name: '梦殒春宵',
        roles: TEST_ROLES,
      },
      outcome: { winner: 'evil' },
      players: [
        { id: 'p3', seatIndex: 0, name: 'alice_alt', roleId: 'washerwoman' },
        { id: 'p4', seatIndex: 1, name: 'Carol', roleId: 'imp' },
      ],
    })
    const mOngoing = makeMatch({
      id: 'm-ongoing',
      outcome: undefined,
      players: [{ id: 'p5', seatIndex: 0, name: 'ALICE', roleId: 'imp' }],
    })

    const career = computeHomeCareerSummary(
      [sample, mGood, mEvil, mOngoing].map(buildMatchSummary),
      { alice_alt: 'Alice' },
      'zh-CN',
    )

    expect(career.totalMatches).toBe(3)
    expect(career.finishedMatches).toBe(2)
    expect(career.ongoingMatches).toBe(1)
    expect(career.goodWins).toBe(1)
    expect(career.evilWins).toBe(1)
    expect(career.goodWinRate).toBeCloseTo(0.5)
    expect(career.evilWinRate).toBeCloseTo(0.5)
    expect(career.uniquePlayerCount).toBe(3)
    expect(career.uniqueScriptCount).toBe(2)
  })
})
