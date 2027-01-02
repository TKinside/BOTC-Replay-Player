import { afterEach, describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import { setAppLocale } from '@/i18n'
import {
  buildAliveCountReport,
  buildAlivePlayersListReport,
  buildFieldStatsReport,
  buildLastNightDeathReviveReport,
  buildTodayVotesReport,
  collectPhaseNominationVotes,
  composeFieldStatsReportOption,
  countPhaseDeaths,
  demonRefs,
  deriveAlivePlayerIds,
  extractLifeStateChanges,
  extractPhaseVotedPlayerIds,
  FIELD_STATS_REPORT_OPTIONS,
  findOpenNominationSessions,
  goodCampNames,
  minionRefs,
  outsiderRefs,
  readEventNominationSession,
  readEventNominationVote,
  readEventVoteRecords,
  townsfolkNames,
  townsfolkRefs,
} from './fieldStatsReport'

function sampleMatch(): Match {
  return {
    schemaVersion: 1,
    id: 'm1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [
        { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
        { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
        { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
      ],
    },
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
      { id: 'p3', seatIndex: 2, name: '夜枭', roleId: 'poisoner' },
      { id: 'p4', seatIndex: 3, name: '未定', roleId: 'drunk' },
    ],
    phases: [
      { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
      { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
      { id: 'n2', kind: 'night', index: 2, label: '第 2 夜' },
      { id: 'd2', kind: 'day', index: 2, label: '第 2 天' },
    ],
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

describe('fieldStatsReport', () => {
  it('lists townsfolk, outsiders, minions, demons, and good camp by assigned roles', () => {
    const match = sampleMatch()
    expect(townsfolkNames(match)).toEqual(['阿徒'])
    expect(goodCampNames(match)).toEqual(['阿徒', '未定'])
    expect(townsfolkRefs(match)).toEqual(['@#p1'])
    expect(outsiderRefs(match)).toEqual(['@#p4'])
    expect(minionRefs(match)).toEqual(['@#p3'])
    expect(demonRefs(match)).toEqual(['@#p2'])
  })

  it('buildFieldStatsReport summarizes seats and factions with player tokens', () => {
    const report = buildFieldStatsReport(sampleMatch())
    expect(report).toContain('场上 4 人，已指派 4 人，未指派 0 人。')
    expect(report).toContain('镇民（1人）：@#p1')
    expect(report).toContain('外来者（1人）：@#p4')
    expect(report).toContain('爪牙（1人）：@#p3')
    expect(report).toContain('恶魔（1人）：@#p2')
  })

  it('reflects dynamic role and alignment changes from event logs', () => {
    const match = sampleMatch()
    match.events = [
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p2现在是善良阵营。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p3现在是@洗衣妇。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
    ]
    expect(goodCampNames(match)).toEqual(['阿徒', '小果', '未定'])
    expect(townsfolkNames(match)).toEqual(['阿徒', '夜枭'])
  })

  it('exposes the field stats report options including today-votes', () => {
    expect(FIELD_STATS_REPORT_OPTIONS.map((o) => o.label)).toEqual([
      '汇报上个夜晚的死亡/复活情况',
      '汇报当前场上存活玩家的数量',
      '列出当前场上的存活玩家',
      '今日投票（统计本阶段投票玩家）',
      '汇总当前座位与阵营人数',
    ])
  })

  it('parses deaths and revivals while ignoring non-death execution records', () => {
    const match = sampleMatch()
    const cases: Array<[string, Array<{ playerId: string; alive: boolean }>]> = [
      ['@#p1死亡了。', [{ playerId: 'p1', alive: false }]],
      ['@#p1死于处决。', [{ playerId: 'p1', alive: false }]],
      ['@#p1被处决。', [{ playerId: 'p1', alive: false }]],
      ['@#p1被处决了。', [{ playerId: 'p1', alive: false }]],
      ['@#p1因@#p2的能力而死亡。', [{ playerId: 'p1', alive: false }]],
      ['@#p1因@#p2的能力而死亡了。', [{ playerId: 'p1', alive: false }]],
      ['@#p1代替@#p2死亡。', [{ playerId: 'p1', alive: false }]],
      ['@#p1代替@#p2死亡了。', [{ playerId: 'p1', alive: false }]],
      ['@#p2使@#p1死亡了。', [{ playerId: 'p1', alive: false }]],
      ['@#p1因@#p2而不会死亡。', []],
      ['@#p1被处决，但不会死亡。', []],
      ['@#p1被处决，但因@#p2的能力不会死亡。', []],
      ['昨晚@#p1死亡了。', []],
      ['@#p1复活了。', [{ playerId: 'p1', alive: true }]],
      ['@#p1因@#p2的能力而复活。', [{ playerId: 'p1', alive: true }]],
      ['@#p1因@#p2的能力而复活了。', [{ playerId: 'p1', alive: true }]],
      ['@#p2使@#p1复活了。', [{ playerId: 'p1', alive: true }]],
      ['[#9E2A2B|@#p1被处决]，但[#1D56A3|不会死亡]。', []],
      ['[#9E2A2B|昨晚@#p1死亡了。]', []],
      ['@#p1[#9E2A2B|死亡了]。', [{ playerId: 'p1', alive: false }]],
    ]
    for (const [text, expected] of cases) {
      expect(
        extractLifeStateChanges(
          {
            typeId: 'announce',
            text,
          },
          { roles: match.script.roles, players: match.players },
        ),
      ).toEqual(expected)
    }
  })

  it('builds last-night death/revive, alive-count, and alive-players reports accurately', () => {
    const match = sampleMatch()

    // Before any night phase
    expect(buildLastNightDeathReviveReport(match, 'setup')).toBe(
      '尚未经历夜晚阶段，暂无昨夜死亡/复活情况',
    )

    // Peaceful night
    expect(buildLastNightDeathReviveReport(match, 'd1')).toBe(
      '昨晚平安夜，无人死亡',
    )

    // Night 1: p1 dies, p4 is executed but does not die
    match.events = [
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1死亡了。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p4被处决，但不会死亡。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      // Night 2: p1 revives, p3 dies by ability
      {
        id: 'e3',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p1因@#p4的能力而复活。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p3因@#p2的能力而死亡。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ]

    // At Day 1
    expect(deriveAlivePlayerIds(match, 'd1')).toEqual(
      new Set(['p2', 'p3', 'p4']),
    )
    expect(buildLastNightDeathReviveReport(match, 'd1')).toBe('昨晚@#p1死亡了')
    expect(buildAliveCountReport(match, 'd1')).toBe(
      '当前场上共有 3 名玩家存活（共 4 人，1 人已死亡）',
    )
    expect(buildAlivePlayersListReport(match, 'd1')).toBe(
      '当前场上存活玩家（3人）：@#p2、@#p3、@#p4',
    )

    // At Day 2 (both death & revival in Night 2)
    expect(deriveAlivePlayerIds(match, 'd2')).toEqual(
      new Set(['p1', 'p2', 'p4']),
    )
    expect(
      composeFieldStatsReportOption('last-night-death-revive', match, 'd2'),
    ).toBe('昨晚@#p3死亡了，@#p1复活了')
    expect(
      composeFieldStatsReportOption('alive-count', match, 'd2'),
    ).toBe('当前场上共有 3 名玩家存活（共 4 人，1 人已死亡）')
    expect(
      composeFieldStatsReportOption('alive-players', match, 'd2'),
    ).toBe('当前场上存活玩家（3人）：@#p1、@#p2、@#p4')
  })

  it('countPhaseDeaths counts unique net deaths per phase and ignores negated or summary lines', () => {
    const match = sampleMatch()
    match.events = [
      {
        id: 'e1',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p1[#9E2A2B|死亡了]。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'e2',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p4被处决，但不会死亡。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      {
        id: 'e3',
        phaseId: 'd1',
        typeId: 'announce',
        text: '昨晚@#p1死亡了。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      {
        id: 'e4',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p2死亡了。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
      {
        id: 'e5',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p3因@#p2的能力而死亡。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {},
      },
      {
        id: 'e6',
        phaseId: 'n2',
        typeId: 'announce',
        text: '@#p2复活了。',
        at: '2026-01-01T00:06:00.000Z',
        payload: {},
      },
    ]

    expect(countPhaseDeaths(match, 'setup')).toBe(0)
    expect(countPhaseDeaths(match, 'n1')).toBe(1)
    expect(countPhaseDeaths(match, 'd1')).toBe(0)
    expect(countPhaseDeaths(match, 'n2')).toBe(1)
  })

  it('handles cause-attributed execution deaths, group deaths, multi-player deaths, and ignores 【声称】 deaths', () => {
    const match = sampleMatch()
    expect(
      extractLifeStateChanges(
        {
          typeId: 'announce',
          text: '@#p1因@#p2的能力而死于处决了。@#p1【声称】死亡了。',
        },
        { roles: match.script.roles, players: match.players },
      ),
    ).toEqual([{ playerId: 'p1', alive: false }])

    expect(
      extractLifeStateChanges(
        {
          typeId: 'announce',
          text: '全体玩家因@#p4的能力而死亡了。',
        },
        { roles: match.script.roles, players: match.players },
      ),
    ).toEqual([
      { playerId: 'p1', alive: false },
      { playerId: 'p2', alive: false },
      { playerId: 'p3', alive: false },
      { playerId: 'p4', alive: false },
    ])

    expect(
      extractLifeStateChanges(
        {
          typeId: 'announce',
          text: '@#p2【声称】因@#p3的能力而死于处决了。',
        },
        { roles: match.script.roles, players: match.players },
      ),
    ).toEqual([])
  })

  it('extracts phase voted players from stats-only payload, visible voter lists, and standalone voted logs while ignoring claims and summary lines', () => {
    const match = sampleMatch()
    match.events = [
      // Earlier phase vote must not leak into d1
      {
        id: 'e0',
        phaseId: 'n1',
        typeId: 'announce',
        text: '@#p4投了票。',
        at: '2026-01-01T00:00:30.000Z',
        payload: {},
      },
      // Hidden stats-only voter record in payload
      {
        id: 'e1',
        phaseId: 'd1',
        typeId: 'nominate',
        text: '@#p1提名了@#p2（2票）。',
        at: '2026-01-01T00:01:00.000Z',
        payload: {
          voteRecords: [
            {
              voterIds: ['p1', 'p3'],
              votes: 2,
              nomineeId: 'p2',
              hiddenInText: true,
            },
          ],
        },
      },
      // Visible inline voter text
      {
        id: 'e2',
        phaseId: 'd1',
        typeId: 'nominate',
        text: '@#p2提名了说书人（-1票，投票：@#p2）。',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
      // Claimed vote must be ignored
      {
        id: 'e3',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p4【声称】投了票。',
        at: '2026-01-01T00:03:00.000Z',
        payload: {},
      },
      // Prior summary line must not self-feed
      {
        id: 'e4',
        phaseId: 'd1',
        typeId: 'announce',
        text: '今日投票玩家（共1人）：@#p4。',
        at: '2026-01-01T00:04:00.000Z',
        payload: {},
      },
    ]

    expect(readEventVoteRecords(match.events[1]!)).toEqual([
      {
        voterIds: ['p1', 'p3'],
        votes: 2,
        nomineeId: 'p2',
        hiddenInText: true,
      },
    ])
    expect(extractPhaseVotedPlayerIds(match, 'd1')).toEqual(['p1', 'p2', 'p3'])
    expect(buildTodayVotesReport(['p1', 'p2', 'p3'], match)).toBe(
      '今日投票玩家（共3人）：@#p1、@#p2、@#p3',
    )
    expect(buildTodayVotesReport(['p4', 'p1'], match)).toBe(
      '今日投票玩家（共2人）：@#p1、@#p4',
    )
    expect(buildTodayVotesReport([], match)).toBe('今日无人投票')
    expect(composeFieldStatsReportOption('today-votes', match, 'd1')).toBe(
      '今日投票玩家（共3人）：@#p1、@#p2、@#p3',
    )
    expect(composeFieldStatsReportOption('today-votes', match, 'd2')).toBe(
      '今日无人投票',
    )
  })

  it('tracks open nomination sessions per phase and deduplicates split vs legacy votes by sessionId', () => {
    const match = sampleMatch()
    match.events = [
      // Legacy combined nomination with votes
      {
        id: 'e-legacy',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p1提名了@#p2（2票）。',
        at: '2026-01-01T00:01:00.000Z',
        actorPlayerIds: ['p1'],
        payload: {
          voteRecords: [
            { voterIds: ['p1', 'p3'], nomineeId: 'p2', votes: 2, hiddenInText: true },
          ],
        },
      },
      // Split session #1: opened then closed by nominationVote
      {
        id: 'e-s1-open',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p2提名了@#p3。',
        at: '2026-01-01T00:02:00.000Z',
        actorPlayerIds: ['p2'],
        targetPlayerIds: ['p3'],
        payload: {
          nominationSession: {
            id: 'nom-1',
            nominatorId: 'p2',
            targetId: 'p3',
            status: 'open',
          },
        },
      },
      {
        id: 'e-s1-speech',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p2 发言：我觉得他是投毒者。',
        at: '2026-01-01T00:02:30.000Z',
        payload: { nominationSessionId: 'nom-1' },
      },
      {
        id: 'e-s1-vote',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p2提名@#p3投票结果：3票（投票：@#p2、@#p3、@#p4）。',
        at: '2026-01-01T00:03:00.000Z',
        actorPlayerIds: ['p2'],
        targetPlayerIds: ['p3'],
        payload: {
          nominationSessionId: 'nom-1',
          nominationVote: {
            sessionId: 'nom-1',
            nominatorId: 'p2',
            targetId: 'p3',
            voteCount: 3,
          },
          voteRecords: [
            {
              sessionId: 'nom-1',
              voterIds: ['p2', 'p3', 'p4'],
              nomineeId: 'p3',
              votes: 3,
              hiddenInText: false,
            },
          ],
        },
      },
      // Duplicate vote event with the same sessionId must be deduplicated
      {
        id: 'e-s1-vote-dup',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p2提名@#p3投票结果：3票（投票：@#p2、@#p3、@#p4）。',
        at: '2026-01-01T00:03:10.000Z',
        payload: {
          nominationVote: {
            sessionId: 'nom-1',
            nominatorId: 'p2',
            targetId: 'p3',
            voteCount: 3,
          },
          voteRecords: [
            {
              sessionId: 'nom-1',
              voterIds: ['p2', 'p3', 'p4'],
              nomineeId: 'p3',
              votes: 3,
            },
          ],
        },
      },
      // Split session #2: still open in d1 (Storyteller target)
      {
        id: 'e-s2-open',
        phaseId: 'd1',
        typeId: 'announce',
        text: '@#p4提名了说书人。',
        at: '2026-01-01T00:04:00.000Z',
        actorPlayerIds: ['p4'],
        payload: {
          nominationSession: {
            id: 'nom-2',
            nominatorId: 'p4',
            targetStoryteller: true,
            status: 'open',
          },
        },
      },
      // Open session in d2 must not leak into d1
      {
        id: 'e-s3-open-d2',
        phaseId: 'd2',
        typeId: 'announce',
        text: '@#p1提名了@#p4。',
        at: '2026-01-01T00:05:00.000Z',
        payload: {
          nominationSession: {
            id: 'nom-3',
            nominatorId: 'p1',
            targetId: 'p4',
            status: 'open',
          },
        },
      },
    ]

    expect(readEventNominationSession(match.events[1]!)).toEqual({
      id: 'nom-1',
      nominatorId: 'p2',
      targetId: 'p3',
      status: 'open',
    })
    expect(readEventNominationVote(match.events[3]!)).toEqual({
      sessionId: 'nom-1',
      nominatorId: 'p2',
      targetId: 'p3',
      voteCount: 3,
    })

    const openD1 = findOpenNominationSessions(match.events, 'd1')
    expect(openD1).toEqual([
      {
        id: 'nom-2',
        nominatorId: 'p4',
        targetStoryteller: true,
        status: 'open',
        eventId: 'e-s2-open',
        phaseId: 'd1',
      },
    ])
    const openD2 = findOpenNominationSessions(match.events, 'd2')
    expect(openD2).toHaveLength(1)
    expect(openD2[0]?.id).toBe('nom-3')

    const voteSummaries = collectPhaseNominationVotes(match, 'd1')
    expect(voteSummaries).toEqual([
      {
        eventId: 'e-legacy',
        nominatorId: 'p1',
        targetId: 'p2',
        voteCount: 2,
        voterIds: ['p1', 'p3'],
      },
      {
        sessionId: 'nom-1',
        eventId: 'e-s1-vote',
        nominatorId: 'p2',
        targetId: 'p3',
        voteCount: 3,
        voterIds: ['p2', 'p3', 'p4'],
      },
    ])
    expect(extractPhaseVotedPlayerIds(match, 'd1')).toEqual(['p1', 'p2', 'p3', 'p4'])
  })

  it('handles fake-dead (town-square dead), living-corpse (town-square alive), and ignores 【代报】 clauses', () => {
    const match = sampleMatch()
    expect(
      extractLifeStateChanges(
        { typeId: 'announce', text: '@#p2假死了。' },
        { roles: match.script.roles, players: match.players },
      ),
    ).toEqual([{ playerId: 'p2', alive: false }])

    expect(
      extractLifeStateChanges(
        { typeId: 'announce', text: '@#p2进入了活尸状态。' },
        { roles: match.script.roles, players: match.players },
      ),
    ).toEqual([{ playerId: 'p2', alive: true }])

    expect(
      extractLifeStateChanges(
        { typeId: 'announce', text: '@#p1【代报】@#p2死亡了。' },
        { roles: match.script.roles, players: match.players },
      ),
    ).toEqual([])
  })
})

describe('fieldStatsReport English support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('extracts EN deaths/votes and formats English field summary reports cleanly', () => {
    setAppLocale('en', { persist: false })
    const match = sampleMatch()
    match.events = [
      {
        id: 'en-d',
        phaseId: 'n1',
        typeId: 'custom',
        text: '@#p2 died.',
        at: '2026-01-01T00:01:00.000Z',
        payload: {},
      },
      {
        id: 'en-v',
        phaseId: 'd1',
        typeId: 'custom',
        text: '@#p1 nominated @#p3, 2 votes (voters: @#p1, @#p3).',
        at: '2026-01-01T00:02:00.000Z',
        payload: {},
      },
    ]

    const lastNight = buildLastNightDeathReviveReport(match, 'd1', 'en')
    expect(lastNight).toContain('Last night')
    expect(lastNight).toContain('@#p2')

    const votes = composeFieldStatsReportOption('today-votes', match, 'd1', undefined, 'en')
    expect(votes).toContain('Today’s voters')
    expect(votes).toContain('@#p1')
    expect(votes).toContain('@#p3')

    const alive = buildAliveCountReport(match, 'en')
    expect(alive).toMatch(/Alive players|alive/i)
  })
})
