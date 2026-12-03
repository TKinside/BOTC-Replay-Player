import { describe, expect, it } from 'vitest'
import type { RoleDef } from '@/domain'
import type { Player } from '@/domain'
import { CUSTOM_TEXT_ACTIONS } from '@/registries'
import {
  activeComposerMentionAt,
  activeMentionAt,
  activePlayerMentionAt,
  canBareMatchPlayerName,
  composeCustomTextLog,
  expandLogTextPlain,
  filterPlayersForMention,
  filterRolesForMention,
  insertMention,
  insertPlayerMention,
  parseLogText,
  parseRoleMentions,
  playerMentionToken,
} from './customTextCompose'

const roles: RoleDef[] = [
  {
    id: 'widow',
    name: '寡妇',
    faction: 'minion',
    source: 'official',
  },
  {
    id: 'washerwoman',
    name: '洗衣妇',
    faction: 'townsfolk',
    source: 'official',
  },
  {
    id: 'washerwoman_alt',
    name: '洗衣',
    faction: 'townsfolk',
    source: 'user',
  },
]

describe('composeCustomTextLog', () => {
  it('builds actor + action + target with automatic 了', () => {
    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'choose',
        targetNames: ['B'],
        text: '',
      }),
    ).toBe('A选择了B')
  })

  it('appends free text with automatic 了 and colon for 得知', () => {
    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'learn',
        targetNames: [''],
        text: '寡妇在场',
      }),
    ).toBe('A得知了：寡妇在场')

    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'learn',
        targetNames: [],
        text: '：寡妇在场',
      }),
    ).toBe('A得知了：寡妇在场')
  })

  it('uses only free text when actor and targets are none', () => {
    expect(
      composeCustomTextLog({
        actorName: '',
        actionId: 'learn',
        targetNames: [],
        text: '仅备注',
      }),
    ).toBe('仅备注')
  })

  it('joins multiple targets with顿号 and adds natural comma for trailing clause', () => {
    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'choose',
        targetNames: ['B', 'C'],
        text: '',
      }),
    ).toBe('A选择了B、C')

    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'choose',
        targetNames: ['B'],
        text: '施加保护',
      }),
    ).toBe('A选择了B，施加保护')
  })

  it('handles 死亡 / 复活 / 中毒 / 醉酒 / 疯狂 with automatic 了 for both self and target', () => {
    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'death',
        targetNames: [],
        text: '',
      }),
    ).toBe('A死亡了')

    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'death',
        targetNames: ['B'],
        text: '',
      }),
    ).toBe('A使B死亡了')

    expect(
      composeCustomTextLog({
        actorName: '',
        actionId: 'death',
        targetNames: ['B'],
        text: '',
      }),
    ).toBe('B死亡了')

    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: 'revive',
        targetNames: [],
        text: '因教授能力',
      }),
    ).toBe('A复活了，因教授能力')
  })

  it('ignores empty action id', () => {
    expect(
      composeCustomTextLog({
        actorName: 'A',
        actionId: '',
        targetNames: ['B'],
        text: '备注',
      }),
    ).toBe('AB备注')
  })
})

describe('parseRoleMentions', () => {
  it('splits @role into mention with icon-ready role', () => {
    expect(parseRoleMentions('得知@寡妇在场', roles)).toEqual([
      { kind: 'text', value: '得知' },
      { kind: 'mention', role: roles[0], raw: '@寡妇' },
      { kind: 'text', value: '在场' },
    ])
  })

  it('prefers the longest matching role name', () => {
    const segs = parseRoleMentions('@洗衣妇来了', roles)
    expect(segs).toEqual([
      { kind: 'mention', role: roles[1], raw: '@洗衣妇' },
      { kind: 'text', value: '来了' },
    ])
  })

  it('leaves unmatched @ as plain text', () => {
    expect(parseRoleMentions('有@未知角色', roles)).toEqual([
      { kind: 'text', value: '有@未知角色' },
    ])
  })
})

describe('mention helpers', () => {
  it('detects active @query at cursor', () => {
    expect(activeMentionAt('得知@寡', 4)).toEqual({ start: 2, query: '寡' })
    expect(activeMentionAt('得知 寡妇', 5)).toBeNull()
  })

  it('does not treat @# player tokens as role autocomplete', () => {
    expect(activeMentionAt(`选${playerMentionToken('player-1')}`, 12)).toBeNull()
  })

  it('inserts mention replacing the active query', () => {
    expect(insertMention('得知@寡', 4, '寡妇')).toEqual({
      value: '得知@寡妇',
      cursor: 5,
    })
  })

  it('filters roles for autocomplete', () => {
    expect(filterRolesForMention(roles, '寡').map((r) => r.id)).toEqual([
      'widow',
    ])
  })
})

const players: Player[] = [
  { id: 'player-a', seatIndex: 0, name: '爱丽丝', roleId: 'washerwoman' },
  { id: 'player-b', seatIndex: 1, name: '鲍勃', roleId: 'widow' },
  { id: 'player-c', seatIndex: 2, name: '卡罗' },
]

describe('parseLogText players', () => {
  it('expands @#playerId to player+role when assigned', () => {
    const text = `${playerMentionToken('player-a')}选择${playerMentionToken('player-b')}`
    const segs = parseLogText(text, { roles, players })
    expect(segs).toEqual([
      {
        kind: 'player',
        player: players[0],
        role: roles[1],
        raw: playerMentionToken('player-a'),
      },
      { kind: 'text', value: '选择' },
      {
        kind: 'player',
        player: players[1],
        role: roles[0],
        raw: playerMentionToken('player-b'),
      },
    ])
  })

  it('leaves unassigned players without a role', () => {
    const segs = parseLogText(playerMentionToken('player-c'), {
      roles,
      players,
    })
    expect(segs).toEqual([
      {
        kind: 'player',
        player: players[2],
        role: undefined,
        raw: playerMentionToken('player-c'),
      },
    ])
  })

  it('matches bare player names in free text', () => {
    const segs = parseLogText('爱丽丝选择鲍勃', { roles, players })
    expect(segs.map((s) => s.kind)).toEqual(['player', 'text', 'player'])
  })

  it('expands tokens to plain name(role) for export', () => {
    expect(
      expandLogTextPlain(
        `${playerMentionToken('player-a')}选择${playerMentionToken('player-c')}`,
        { roles, players },
      ),
    ).toBe('爱丽丝(洗衣妇)选择卡罗')
  })
})

describe('compose with player tokens', () => {
  it('embeds tokens for rich rendering', () => {
    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'choose',
        targetNames: [playerMentionToken('player-b')],
        text: '',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}选择了${playerMentionToken('player-b')}`,
    )
  })
})

describe('canBareMatchPlayerName', () => {
  it('rejects numeric-only nicknames that would collide in free text', () => {
    expect(canBareMatchPlayerName('1')).toBe(false)
    expect(canBareMatchPlayerName('222')).toBe(false)
    expect(canBareMatchPlayerName('爱丽丝')).toBe(true)
  })
})

describe('parseLogText numeric nicknames', () => {
  it('still resolves @# tokens for digit nicknames', () => {
    const digitPlayers: Player[] = [
      { id: 'p-1', seatIndex: 0, name: '1', roleId: 'washerwoman' },
      { id: 'p-222', seatIndex: 1, name: '222', roleId: 'widow' },
    ]
    const text = `${playerMentionToken('p-1')}提名了${playerMentionToken('p-222')}（5票）`
    const segs = parseLogText(text, { roles, players: digitPlayers })
    expect(segs.map((s) => s.kind)).toEqual([
      'player',
      'text',
      'player',
      'text',
    ])
    expect(expandLogTextPlain(text, { roles, players: digitPlayers })).toBe(
      '1(洗衣妇)提名了222(寡妇)（5票）',
    )
  })

  it('does not bare-match digit nicknames inside vote counts', () => {
    const digitPlayers: Player[] = [
      { id: 'p-1', seatIndex: 0, name: '1', roleId: 'washerwoman' },
    ]
    const segs = parseLogText('提名了某人（5票）', {
      roles,
      players: digitPlayers,
    })
    expect(segs).toEqual([{ kind: 'text', value: '提名了某人（5票）' }])
  })
})

describe('CUSTOM_TEXT_ACTIONS registry', () => {
  it('exposes concise action verbs (without 了) in the dropdown', () => {
    expect(CUSTOM_TEXT_ACTIONS.map((a) => a.label)).toEqual([
      '得知',
      '选择',
      '死亡',
      '复活',
      '中毒',
      '醉酒',
      '疯狂',
      '查看',
      '猜测',
      '拜访说书人',
    ])
  })

  it('composes 拜访说书人, 中毒, 死亡, and 疯狂 with natural 了 and punctuation', () => {
    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'visit-storyteller',
        targetNames: [],
        text: '询问技能',
      }),
    ).toBe(`${playerMentionToken('player-a')}拜访了说书人，询问技能`)

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'poison',
        targetNames: [],
        text: '',
      }),
    ).toBe(`${playerMentionToken('player-a')}中毒了`)

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'mad',
        targetNames: [],
        text: '自己是@洗衣妇',
      }),
    ).toBe(`${playerMentionToken('player-a')}疯狂了：自己是@洗衣妇`)

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'guess',
        targetNames: [playerMentionToken('player-b')],
        text: '是@寡妇',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}猜测了：${playerMentionToken('player-b')}是@寡妇`,
    )
  })
})

describe('& player mentions', () => {
  const shortAndOverlapPlayers: Player[] = [
    { id: 'p-a', seatIndex: 0, name: 'A', roleId: 'washerwoman' },
    { id: 'p-1', seatIndex: 1, name: '1', roleId: 'widow' },
    { id: 'p-12', seatIndex: 2, name: '12', roleId: 'washerwoman_alt' },
    { id: 'p-unassigned', seatIndex: 3, name: 'B' },
    { id: 'p-cn', seatIndex: 4, name: '爱丽丝', roleId: 'washerwoman' },
  ]

  it('parses &player mentions for Chinese, single-letter, numeric, and unassigned names', () => {
    const segs = parseLogText('&A告知&12和&B：&爱丽丝是@寡妇', {
      roles,
      players: shortAndOverlapPlayers,
    })
    expect(segs).toEqual([
      {
        kind: 'player',
        player: shortAndOverlapPlayers[0],
        role: roles[1],
        raw: '&A',
      },
      { kind: 'text', value: '告知' },
      {
        kind: 'player',
        player: shortAndOverlapPlayers[2],
        role: roles[2],
        raw: '&12',
      },
      { kind: 'text', value: '和' },
      {
        kind: 'player',
        player: shortAndOverlapPlayers[3],
        role: undefined,
        raw: '&B',
      },
      { kind: 'text', value: '：' },
      {
        kind: 'player',
        player: shortAndOverlapPlayers[4],
        role: roles[1],
        raw: '&爱丽丝',
      },
      { kind: 'text', value: '是' },
      { kind: 'role', role: roles[0], raw: '@寡妇' },
    ])
    expect(
      expandLogTextPlain('&A告知&12和&B：&爱丽丝是@寡妇', {
        roles,
        players: shortAndOverlapPlayers,
      }),
    ).toBe('A(洗衣妇)告知12(洗衣)和B：爱丽丝(洗衣妇)是寡妇')
  })

  it('leaves unmatched & as plain text', () => {
    expect(
      parseLogText('提及&不存在的玩家与&', {
        roles,
        players: shortAndOverlapPlayers,
      }),
    ).toEqual([{ kind: 'text', value: '提及&不存在的玩家与&' }])
  })

  it('detects active & and @ mentions and inserts &playerName cleanly', () => {
    expect(activePlayerMentionAt('得知&爱', 4)).toEqual({
      start: 2,
      query: '爱',
    })
    expect(activeComposerMentionAt('得知&爱', 4)).toEqual({
      kind: 'player',
      start: 2,
      query: '爱',
    })
    expect(activeComposerMentionAt('&A得知@寡', 6)).toEqual({
      kind: 'role',
      start: 4,
      query: '寡',
    })
    expect(activeMentionAt('@寡&A', 4)).toBeNull()
    expect(activeComposerMentionAt('@寡&A', 4)).toEqual({
      kind: 'player',
      start: 2,
      query: 'A',
    })
    expect(insertPlayerMention('得知&爱', 4, '爱丽丝')).toEqual({
      value: '得知&爱丽丝',
      cursor: 6,
    })
  })

  it('filters players by name, seat number, or role name', () => {
    expect(
      filterPlayersForMention(shortAndOverlapPlayers, '', roles).map(
        (p) => p.id,
      ),
    ).toEqual(['p-a', 'p-1', 'p-12', 'p-unassigned', 'p-cn'])
    expect(
      filterPlayersForMention(shortAndOverlapPlayers, '寡妇', roles).map(
        (p) => p.id,
      ),
    ).toEqual(['p-1'])
    expect(
      filterPlayersForMention(shortAndOverlapPlayers, '4号', roles).map(
        (p) => p.id,
      ),
    ).toEqual(['p-unassigned'])
    expect(
      filterPlayersForMention(shortAndOverlapPlayers, 'a', roles).map(
        (p) => p.id,
      ),
    ).toEqual(['p-a'])
  })
})
