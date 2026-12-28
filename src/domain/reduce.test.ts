import { describe, expect, it } from 'vitest'
import {
  appendEvent,
  canMoveEvent,
  moveEvent,
  reduceMatch,
  reducePlayerStatuses,
  removeEvent,
  reorderEvent,
  updateEvent,
} from './reduce'
import {
  addPlayer,
  addPlayers,
  advancePhase,
  analyzeScriptSwitch,
  assignCognitiveOverrideRole,
  assignRole,
  formatPhaseEnLabel,
  formatPhaseLabel,
  movePlayerSeat,
  parsePlayerNames,
  readMatchDemonBluffs,
  reconcileMatchOpeningSetup,
  removePhase,
  replaceMatchOpeningSetup,
  setMatchDemonBluffs,
  setScript,
  shufflePlayerSeats,
  swapPlayerSeats,
} from './matchMutations'
import type { Match } from './types'

function emptyMatch(): Match {
  return {
    schemaVersion: 1,
    id: 'match-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [],
    },
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: 'Alice' },
      { id: 'p2', seatIndex: 1, name: 'Bob' },
    ],
    phases: [{ id: 'night-1', kind: 'night', index: 1, label: '第一夜' }],
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

describe('domain/reduceMatch', () => {
  it('derives MatchView without needing DOM', () => {
    expect(typeof document).toBe('undefined')

    const match = emptyMatch()
    const view = reduceMatch(match)

    expect(view.matchId).toBe('match-1')
    expect(view.playerCount).toBe(2)
    expect(view.eventCount).toBe(0)
    expect(view.currentPhase?.kind).toBe('night')
  })

  it('appendEvent is append-only and updates counts via reduce', () => {
    const match = emptyMatch()
    const next = appendEvent(match, {
      id: 'evt-1',
      typeId: 'custom',
      phaseId: 'night-1',
      at: '2026-01-01T01:00:00.000Z',
      payload: {},
      text: '占位事件',
    })

    expect(match.events).toHaveLength(0)
    expect(reduceMatch(next).eventCount).toBe(1)
  })

  it('removeEvent drops one event and is a no-op for unknown ids', () => {
    const match = appendEvent(emptyMatch(), {
      id: 'evt-1',
      typeId: 'custom',
      phaseId: 'night-1',
      at: '2026-01-01T01:00:00.000Z',
      payload: {},
      text: '占位事件',
    })
    expect(removeEvent(match, 'missing')).toBe(match)
    const next = removeEvent(match, 'evt-1')
    expect(next.events).toHaveLength(0)
    expect(reduceMatch(next).eventCount).toBe(0)
  })

  it('moveEvent reorders within a phase and crosses into adjacent phases', () => {
    let match = emptyMatch()
    match = {
      ...match,
      phases: [
        { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'night-1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'day-1', kind: 'day', index: 1, label: '第 1 天' },
      ],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T01:00:00.000Z',
          payload: {},
          text: '夜甲',
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T01:01:00.000Z',
          payload: {},
          text: '夜乙',
        },
        {
          id: 'e3',
          typeId: 'custom',
          phaseId: 'day-1',
          at: '2026-01-01T02:00:00.000Z',
          payload: {},
          text: '昼甲',
        },
      ],
    }

    expect(moveEvent(match, 'missing', 'up')).toBe(match)
    expect(canMoveEvent(match, 'e1', 'up')).toBe(true)
    expect(canMoveEvent(match, 'e3', 'down')).toBe(false)

    match = moveEvent(match, 'e2', 'up')
    expect(match.events.map((e) => e.id)).toEqual(['e2', 'e1', 'e3'])
    expect(match.events.every((e) => e.id !== 'e2' || e.phaseId === 'night-1')).toBe(
      true,
    )

    match = moveEvent(match, 'e2', 'up')
    expect(match.events.find((e) => e.id === 'e2')?.phaseId).toBe('setup')
    expect(
      match.events.filter((e) => e.phaseId === 'setup').map((e) => e.id),
    ).toEqual(['e2'])
    expect(canMoveEvent(match, 'e2', 'up')).toBe(false)
    expect(moveEvent(match, 'e2', 'up')).toBe(match)

    match = moveEvent(match, 'e1', 'down')
    expect(match.events.find((e) => e.id === 'e1')?.phaseId).toBe('day-1')
    expect(
      match.events.filter((e) => e.phaseId === 'day-1').map((e) => e.id),
    ).toEqual(['e1', 'e3'])
  })

  it('reorderEvent supports drag-and-drop within a phase, across phases, and into empty phases', () => {
    let match = emptyMatch()
    match = {
      ...match,
      phases: [
        { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'night-1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'day-1', kind: 'day', index: 1, label: '第 1 天' },
      ],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T01:00:00.000Z',
          payload: {},
          text: '夜一',
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T01:01:00.000Z',
          payload: {},
          text: '夜二',
        },
        {
          id: 'e3',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T01:02:00.000Z',
          payload: {},
          text: '夜三',
        },
        {
          id: 'e4',
          typeId: 'custom',
          phaseId: 'day-1',
          at: '2026-01-01T02:00:00.000Z',
          payload: {},
          text: '昼一',
        },
      ],
    }

    // No-op for unknown event or phase or same position
    expect(reorderEvent(match, 'missing', 'night-1', 0)).toBe(match)
    expect(reorderEvent(match, 'e1', 'missing-phase', 0)).toBe(match)
    expect(reorderEvent(match, 'e1', 'night-1', 0)).toBe(match)

    // Move e3 to top of night-1
    match = reorderEvent(match, 'e3', 'night-1', 0)
    expect(
      match.events.filter((e) => e.phaseId === 'night-1').map((e) => e.id),
    ).toEqual(['e3', 'e1', 'e2'])

    // Move e3 to bottom of night-1 (index 3 means after last item)
    match = reorderEvent(match, 'e3', 'night-1', 3)
    expect(
      match.events.filter((e) => e.phaseId === 'night-1').map((e) => e.id),
    ).toEqual(['e1', 'e2', 'e3'])

    // Move e2 across into day-1 at index 1 (after e4)
    match = reorderEvent(match, 'e2', 'day-1', 1)
    expect(match.events.find((e) => e.id === 'e2')?.phaseId).toBe('day-1')
    expect(
      match.events.filter((e) => e.phaseId === 'day-1').map((e) => e.id),
    ).toEqual(['e4', 'e2'])

    // Move e1 into empty setup phase
    match = reorderEvent(match, 'e1', 'setup', 0)
    expect(match.events.find((e) => e.id === 'e1')?.phaseId).toBe('setup')
    expect(
      match.events.filter((e) => e.phaseId === 'setup').map((e) => e.id),
    ).toEqual(['e1'])
  })

  it('updateEvent edits text, phaseId, and images while leaving other fields intact', () => {
    let match = emptyMatch()
    match = {
      ...match,
      phases: [
        { id: 'night-1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'day-1', kind: 'day', index: 1, label: '第 1 天' },
      ],
      events: [
        {
          id: 'e1',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T01:00:00.000Z',
          payload: { icons: ['death-revive'] },
          text: '原始记录。',
        },
      ],
    }

    expect(updateEvent(match, 'missing', { text: 'x' })).toBe(match)

    const updated = updateEvent(match, 'e1', {
      text: '已修改的记录。',
      phaseId: 'day-1',
      images: [
        {
          id: 'img-1',
          dataUrl: 'data:image/png;base64,AA==',
          width: 100,
          height: 100,
        },
      ],
    })
    expect(updated.events[0]).toMatchObject({
      id: 'e1',
      phaseId: 'day-1',
      text: '已修改的记录。',
      payload: { icons: ['death-revive'] },
      images: [
        {
          id: 'img-1',
          dataUrl: 'data:image/png;base64,AA==',
          width: 100,
          height: 100,
        },
      ],
    })

    // Clearing images removes property cleanly
    const cleared = updateEvent(updated, 'e1', { images: [] })
    expect(cleared.events[0]?.images).toBeUndefined()

    // Explicit update of actorPlayerIds, targetPlayerIds, payload, statusApply preserves id & order
    const patched = updateEvent(cleared, 'e1', {
      actorPlayerIds: ['p1'],
      targetPlayerIds: ['p2', 'p3'],
      payload: { logIcons: ['choose'], customFlag: true },
      statusApply: [{ playerId: 'p2', statusId: 'poisoned', op: 'add' }],
    })
    expect(patched.events[0]).toMatchObject({
      id: 'e1',
      actorPlayerIds: ['p1'],
      targetPlayerIds: ['p2', 'p3'],
      payload: { logIcons: ['choose'], customFlag: true },
      statusApply: [{ playerId: 'p2', statusId: 'poisoned', op: 'add' }],
    })

    // Partial update omits optional keys -> preserves existing values
    const partial = updateEvent(patched, 'e1', { text: '再次修改。' })
    expect(partial.events[0]?.actorPlayerIds).toEqual(['p1'])
    expect(partial.events[0]?.targetPlayerIds).toEqual(['p2', 'p3'])
    expect(partial.events[0]?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
    ])

    // Explicit empty / undefined clears optional fields cleanly
    const wiped = updateEvent(partial, 'e1', {
      actorPlayerIds: [],
      targetPlayerIds: undefined,
      payload: undefined,
      statusApply: [],
    })
    expect(wiped.events[0]?.actorPlayerIds).toBeUndefined()
    expect(wiped.events[0]?.targetPlayerIds).toBeUndefined()
    expect(wiped.events[0]?.payload).toEqual({})
    expect(wiped.events[0]?.statusApply).toBeUndefined()
  })

  it('reducePlayerStatuses applies poison/death patches', () => {
    const statuses = reducePlayerStatuses([
      {
        id: 'e1',
        typeId: 'poison',
        phaseId: 'night-1',
        at: '2026-01-01T01:00:00.000Z',
        payload: {},
        statusApply: [{ playerId: 'p1', statusId: 'poisoned', op: 'add' }],
      },
      {
        id: 'e2',
        typeId: 'death',
        phaseId: 'night-1',
        at: '2026-01-01T01:01:00.000Z',
        payload: {},
        statusApply: [{ playerId: 'p1', statusId: 'dead', op: 'add' }],
      },
    ])
    expect(statuses).toEqual([
      { playerId: 'p1', statuses: ['poisoned', 'dead'] },
    ])
  })
})

describe('domain/matchMutations', () => {
  it('adds players, assigns roles, advances night→day→night', () => {
    let match = emptyMatch()
    match = { ...match, players: [], phases: [{ id: 'setup', kind: 'setup', index: 0 }] }
    match = addPlayer(match, '徒')
    match = assignRole(match, match.players[0]!.id, 'washerwoman')
    expect(match.players[0]?.roleId).toBe('washerwoman')

    match = advancePhase(match)
    expect(match.phases.at(-1)).toMatchObject({ kind: 'night', index: 1 })
    match = advancePhase(match)
    expect(match.phases.at(-1)).toMatchObject({ kind: 'day', index: 1 })
    match = advancePhase(match)
    expect(match.phases.at(-1)).toMatchObject({ kind: 'night', index: 2 })
  })

  it('parsePlayerNames splits lines / 、 / commas / whitespace and skips blanks', () => {
    expect(parsePlayerNames('  阿徒\n\n小果、夜枭, Bob\tCarol  ')).toEqual([
      '阿徒',
      '小果',
      '夜枭',
      'Bob',
      'Carol',
    ])
    expect(parsePlayerNames('   \n、,,  ')).toEqual([])
  })

  it('addPlayers appends seats in order and skips empty names', () => {
    let match = emptyMatch()
    match = { ...match, players: [] }
    match = addPlayers(match, ['阿徒', '  ', '小果', '夜枭'])
    expect(match.players.map((p) => ({ seat: p.seatIndex, name: p.name }))).toEqual([
      { seat: 0, name: '阿徒' },
      { seat: 1, name: '小果' },
      { seat: 2, name: '夜枭' },
    ])
    expect(addPlayers(match, [])).toBe(match)
  })

  it('formatPhaseLabel / En match mini-program style titles', () => {
    expect(formatPhaseLabel('setup', 0)).toBe('准备阶段')
    expect(formatPhaseEnLabel('setup', 0)).toBe('Setup')
    expect(formatPhaseLabel('night', 1)).toBe('第 1 夜')
    expect(formatPhaseEnLabel('night', 1)).toBe('Night 1')
    expect(formatPhaseLabel('day', 1)).toBe('第 1 天')
    expect(formatPhaseEnLabel('day', 1)).toBe('Day 1')
  })

  it('removePhase only drops the latest phase and its events', () => {
    let match = emptyMatch()
    match = {
      ...match,
      phases: [
        { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'night-1', kind: 'night', index: 1, label: '第 1 夜' },
        { id: 'day-1', kind: 'day', index: 1, label: '第 1 天' },
      ],
      events: [
        {
          id: 'e1',
          typeId: 'custom',
          phaseId: 'night-1',
          at: '2026-01-01T01:00:00.000Z',
          payload: {},
          text: '夜事件',
        },
        {
          id: 'e2',
          typeId: 'custom',
          phaseId: 'day-1',
          at: '2026-01-01T02:00:00.000Z',
          payload: {},
          text: '昼事件',
        },
      ],
    }

    expect(removePhase(match, 'night-1')).toBe(match)
    expect(removePhase(match, 'missing')).toBe(match)

    match = removePhase(match, 'day-1')
    expect(match.phases.map((p) => p.id)).toEqual(['setup', 'night-1'])
    expect(match.events.map((e) => e.id)).toEqual(['e1'])

    match = removePhase(match, 'night-1')
    expect(match.phases.map((p) => p.id)).toEqual(['setup'])
    expect(removePhase(match, 'setup')).toBe(match)
  })

  it('syncs match.outcome automatically across appendEvent, updateEvent, removeEvent, and removePhase', () => {
    let match = emptyMatch()
    match = {
      ...match,
      phases: [
        { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
        { id: 'day-1', kind: 'day', index: 1, label: '第 1 天' },
      ],
    }

    match = appendEvent(match, {
      id: 'e-win',
      typeId: 'announce',
      phaseId: 'day-1',
      at: '2026-01-01T02:00:00.000Z',
      payload: {},
      text: '游戏结束，善良阵营获胜。',
    })
    expect(match.outcome).toEqual({ winner: 'good' })
    expect(reduceMatch(match).winner).toBe('good')

    match = updateEvent(match, 'e-win', { text: '游戏结束，邪恶阵营获胜。' })
    expect(match.outcome).toEqual({ winner: 'evil' })
    expect(reduceMatch(match).winner).toBe('evil')

    const removedByEvent = removeEvent(match, 'e-win')
    expect(removedByEvent.outcome).toBeUndefined()
    expect(reduceMatch(removedByEvent).winner).toBeUndefined()

    const removedByPhase = removePhase(match, 'day-1')
    expect(removedByPhase.outcome).toBeUndefined()
    expect(reduceMatch(removedByPhase).winner).toBeUndefined()
  })

  it('analyzeScriptSwitch and setScript preserve shared roles and clear only incompatible ones', () => {
    let match = emptyMatch()
    match = {
      ...match,
      players: [],
      script: {
        origin: { kind: 'official-library', editionId: 'snv' },
        id: 'snv',
        name: '梦殒春宵',
        roles: [
          { id: 'clockmaker', name: '钟表匠', faction: 'townsfolk', source: 'official' },
          { id: 'artist', name: '艺术家', faction: 'townsfolk', source: 'official' },
          { id: 'mutant', name: '畸形秀演员', faction: 'outsider', source: 'official' },
          { id: 'philosopher', name: '哲学家', faction: 'townsfolk', source: 'official' },
          { id: 'vortox', name: '涡流', faction: 'demon', source: 'official' },
        ],
      },
    }
    match = addPlayers(match, ['一号', '二号', '三号'])
    const [p1, p2, p3] = match.players
    match = assignRole(match, p1!.id, 'artist')
    match = assignRole(match, p2!.id, 'clockmaker')
    match = assignRole(match, p3!.id, 'vortox')
    match = assignCognitiveOverrideRole(match, p3!.id, 'mutant')

    const lufScript: Match['script'] = {
      origin: { kind: 'official-library', editionId: 'luf' },
      id: 'luf',
      name: '窃窃私语',
      roles: [
        { id: 'artist', name: '艺术家', faction: 'townsfolk', source: 'official' },
        { id: 'mutant', name: '畸形秀演员', faction: 'outsider', source: 'official' },
        { id: 'leviathan', name: '利维坦', faction: 'demon', source: 'official' },
      ],
    }

    const analysis = analyzeScriptSwitch(match, lufScript)
    expect(analysis.hasConflicts).toBe(true)
    expect(analysis.keptAssignedCount).toBe(2)
    expect(analysis.incompatibleSeats).toEqual([
      {
        playerId: p2!.id,
        seatIndex: 1,
        playerName: '二号',
        lostRoleNames: ['钟表匠'],
      },
      {
        playerId: p3!.id,
        seatIndex: 2,
        playerName: '三号',
        lostRoleNames: ['涡流'],
      },
    ])

    const updated = setScript(match, lufScript, { clearIncompatibleRoles: true })
    expect(updated.players.find((p) => p.id === p1!.id)?.roleId).toBe('artist')
    expect(updated.players.find((p) => p.id === p2!.id)?.roleId).toBeUndefined()
    expect(updated.players.find((p) => p.id === p3!.id)?.roleId).toBeUndefined()
    expect(
      updated.players.find((p) => p.id === p3!.id)?.cognitiveOverrideRoleId,
    ).toBe('mutant')
  })

  it('swaps and shuffles player seats while preserving IDs and role assignments', () => {
    let match = addPlayers(emptyMatch(), ['丙', '丁'])
    const [p1, p2, p3, p4] = match.players
    match = assignRole(match, p1!.id, 'washerwoman')
    match = assignRole(match, p3!.id, 'imp')

    const swapped = swapPlayerSeats(match, p1!.id, p3!.id)
    expect(swapped.players.map((p) => p.id)).toEqual([
      p3!.id,
      p2!.id,
      p1!.id,
      p4!.id,
    ])
    expect(swapped.players.map((p) => p.seatIndex)).toEqual([0, 1, 2, 3])
    expect(swapped.players.find((p) => p.id === p1!.id)?.roleId).toBe('washerwoman')
    expect(swapped.players.find((p) => p.id === p3!.id)?.roleId).toBe('imp')

    const shuffled = shufflePlayerSeats(swapped, () => 0.1)
    expect(shuffled.players).toHaveLength(4)
    expect(shuffled.players.map((p) => p.seatIndex)).toEqual([0, 1, 2, 3])
    expect(new Set(shuffled.players.map((p) => p.id))).toEqual(
      new Set([p1!.id, p2!.id, p3!.id, p4!.id]),
    )
  })

  it('stores up to 3 unique demon bluffs, prunes on script switch, and replaces opening setup cleanly', () => {
    const base = emptyMatch()
    const withBluffs = setMatchDemonBluffs(base, ['washerwoman', 'chef', 'washerwoman', 'imp', 'slayer'])
    expect(readMatchDemonBluffs(withBluffs)).toEqual(['washerwoman', 'chef', 'imp'])

    const nextScript = {
      ...base.script,
      id: 'custom-2',
      roles: [
        { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk' as const, source: 'script-json' as const },
        { id: 'imp', name: '小恶魔', faction: 'demon' as const, source: 'script-json' as const },
      ],
    }
    const switched = setScript(withBluffs, nextScript, { clearIncompatibleRoles: true })
    expect(readMatchDemonBluffs(switched)).toEqual(['washerwoman', 'imp'])

    const replaced = replaceMatchOpeningSetup(switched, {
      players: [
        { name: '新甲', roleId: 'washerwoman' },
        { name: '新乙', roleId: 'imp', cognitiveOverrideRoleId: 'drunk' },
      ],
      demonBluffRoleIds: ['chef'],
    })
    expect(replaced.players.map((p) => p.name)).toEqual(['新甲', '新乙'])
    expect(replaced.players[1]?.cognitiveOverrideRoleId).toBe('drunk')
    expect(readMatchDemonBluffs(replaced)).toEqual(['chef'])
  })

  it('moves player seats preserving all player UUIDs and re-indexing 0..n-1', () => {
    let match = addPlayers(emptyMatch(), ['Carol', 'Dave'])
    const [p1, p2, p3, p4] = match.players
    match = assignRole(match, p4!.id, 'imp')

    // Invalid / no-op moves return original match reference
    expect(movePlayerSeat(match, 1, 1)).toBe(match)
    expect(movePlayerSeat(match, -1, 2)).toBe(match)
    expect(movePlayerSeat(match, 0, 99)).toBe(match)

    const moved = movePlayerSeat(match, 3, 1)
    expect(moved.players.map((p) => p.id)).toEqual([
      p1!.id,
      p4!.id,
      p2!.id,
      p3!.id,
    ])
    expect(moved.players.map((p) => p.seatIndex)).toEqual([0, 1, 2, 3])
    expect(moved.players[1]?.roleId).toBe('imp')
  })

  it('reconciles opening setup losslessly preserving player UUIDs, tail players, and referenced empty seat names', () => {
    let match = addPlayers(emptyMatch(), ['Carol'])
    const [p1, p2, p3] = match.players
    match = assignRole(match, p1!.id, 'chef')
    match = assignRole(match, p2!.id, 'empath')

    const reconciled = reconcileMatchOpeningSetup(match, {
      players: [
        { existingPlayerId: p2!.id, name: 'BobRenamed', roleId: 'fortuneteller' },
        { name: '玩家2', roleId: 'poisoner' },
      ],
      demonBluffRoleIds: ['washerwoman', 'librarian'],
      preserveExtraTailPlayers: true,
      preserveEmptySeatNamesForIds: new Set([p1!.id]),
    })

    // p2 matched by existingPlayerId; seat index 1 matched p2? No, p2 used -> fallback matches p1? Let's verify exact seat order:
    expect(reconciled.players[0]?.id).toBe(p2!.id)
    expect(reconciled.players[0]?.name).toBe('BobRenamed')
    expect(reconciled.players[0]?.roleId).toBe('fortuneteller')
    // Existing players [p1, p2, p3]: seat 1 had p2 (already used), so seat 1 created a fresh player; p1 & p3 preserved in tail
    expect(reconciled.players.map((p) => p.seatIndex)).toEqual([0, 1, 2, 3])
    expect(reconciled.players.some((p) => p.id === p1!.id)).toBe(true)
    expect(reconciled.players.some((p) => p.id === p3!.id)).toBe(true)
    expect(readMatchDemonBluffs(reconciled)).toEqual(['washerwoman', 'librarian'])

    // Direct seat-index match preserves UUID and referenced name when incoming seat is empty generic placeholder
    const sameOrder = reconcileMatchOpeningSetup(match, {
      players: [
        { name: '玩家1', roleId: 'chef' },
        { name: 'Bob2', roleId: 'empath', cognitiveOverrideRoleId: 'drunk' },
      ],
      preserveEmptySeatNamesForIds: new Set([p1!.id]),
    })
    expect(sameOrder.players.map((p) => p.id)).toEqual([p1!.id, p2!.id])
    expect(sameOrder.players[0]?.name).toBe('Alice')
    expect(sameOrder.players[1]?.name).toBe('Bob2')
    expect(sameOrder.players[1]?.cognitiveOverrideRoleId).toBe('drunk')
  })
})

