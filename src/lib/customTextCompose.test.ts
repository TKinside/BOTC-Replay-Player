import { afterEach, describe, expect, it } from 'vitest'
import type { RoleDef } from '@/domain'
import type { Player } from '@/domain'
import { setAppLocale } from '@/i18n'
import { CUSTOM_TEXT_ACTIONS } from '@/registries'
import {
  activeComposerMentionAt,
  activeMentionAt,
  activePlayerMentionAt,
  activeTextColorInRange,
  applyTextColorToRange,
  clearTextColorInRange,
  composeCustomTextLog,
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
  expandLogTextPlain,
  filterPlayersForMention,
  filterRolesForMention,
  hasTextColorInRange,
  insertMention,
  insertPlayerMention,
  normalizeCustomAlignmentLabel,
  normalizeTextColorHex,
  parseLogText,
  parseRoleMentions,
  playerMentionToken,
  stripTextColorMarkup,
  TEXT_COLOR_PRESETS,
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

  it('does not auto-match bare player names without explicit # or @# prefix', () => {
    const segs = parseLogText('爱丽丝选择鲍勃', { roles, players })
    expect(segs).toEqual([{ kind: 'text', value: '爱丽丝选择鲍勃' }])

    const shortNamedPlayers: Player[] = [
      { id: 'p-pig', seatIndex: 0, name: '猪', roleId: 'washerwoman' },
      { id: 'p-god', seatIndex: 1, name: '神人', roleId: 'widow' },
    ]
    const mixed = parseLogText('猪#神人', { roles, players: shortNamedPlayers })
    expect(mixed).toEqual([
      { kind: 'text', value: '猪' },
      {
        kind: 'player',
        player: shortNamedPlayers[1],
        role: roles[0],
        raw: '#神人',
      },
    ])
    expect(
      expandLogTextPlain('猪#神人', { roles, players: shortNamedPlayers }),
    ).toBe('猪神人(寡妇)')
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
      '声称',
      '与X私聊',
      '拜访说书人',
    ])
  })

  it('composes 拜访说书人, 中毒, 死亡, 疯狂, 声称, and 与X私聊 with natural 了 and punctuation', () => {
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

    // 声称 (claim)
    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'claim',
        targetNames: [],
        text: '自己是@洗衣妇',
      }),
    ).toBe(`${playerMentionToken('player-a')}声称自己是@洗衣妇`)

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'claim',
        targetNames: [],
        text: '昨晚没有信息',
      }),
    ).toBe(`${playerMentionToken('player-a')}声称：昨晚没有信息`)

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'claim',
        targetNames: [playerMentionToken('player-b')],
        text: '是@寡妇',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}声称${playerMentionToken('player-b')}是@寡妇`,
    )

    // 与X私聊 (private-chat) replaces X with target(s)
    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'private-chat',
        targetNames: [playerMentionToken('player-b')],
        text: '',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}与${playerMentionToken('player-b')}私聊了`,
    )

    expect(
      composeCustomTextLog({
        actorNames: [playerMentionToken('player-a'), playerMentionToken('player-c')],
        actionId: 'private-chat',
        targetNames: [playerMentionToken('player-b')],
        text: '交换了首夜信息',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}、${playerMentionToken('player-c')}与${playerMentionToken('player-b')}私聊了，交换了首夜信息`,
    )

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'private-chat',
        targetNames: [playerMentionToken('player-b')],
        text: '：约定白天互保',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}与${playerMentionToken('player-b')}私聊了：约定白天互保`,
    )

    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'private-chat',
        targetNames: [],
        text: '讨论局势',
      }),
    ).toBe(`${playerMentionToken('player-a')}进行了私聊，讨论局势`)
  })
})

describe('# player mentions', () => {
  const shortAndOverlapPlayers: Player[] = [
    { id: 'p-a', seatIndex: 0, name: 'A', roleId: 'washerwoman' },
    { id: 'p-1', seatIndex: 1, name: '1', roleId: 'widow' },
    { id: 'p-12', seatIndex: 2, name: '12', roleId: 'washerwoman_alt' },
    { id: 'p-unassigned', seatIndex: 3, name: 'B' },
    { id: 'p-cn', seatIndex: 4, name: '爱丽丝', roleId: 'washerwoman' },
  ]

  it('parses #player mentions for Chinese, single-letter, numeric, and unassigned names', () => {
    const segs = parseLogText('#A告知#12和#B：#爱丽丝是@寡妇', {
      roles,
      players: shortAndOverlapPlayers,
    })
    expect(segs).toEqual([
      {
        kind: 'player',
        player: shortAndOverlapPlayers[0],
        role: roles[1],
        raw: '#A',
      },
      { kind: 'text', value: '告知' },
      {
        kind: 'player',
        player: shortAndOverlapPlayers[2],
        role: roles[2],
        raw: '#12',
      },
      { kind: 'text', value: '和' },
      {
        kind: 'player',
        player: shortAndOverlapPlayers[3],
        role: undefined,
        raw: '#B',
      },
      { kind: 'text', value: '：' },
      {
        kind: 'player',
        player: shortAndOverlapPlayers[4],
        role: roles[1],
        raw: '#爱丽丝',
      },
      { kind: 'text', value: '是' },
      { kind: 'role', role: roles[0], raw: '@寡妇' },
    ])
    expect(
      expandLogTextPlain('#A告知#12和#B：#爱丽丝是@寡妇', {
        roles,
        players: shortAndOverlapPlayers,
      }),
    ).toBe('A(洗衣妇)告知12(洗衣)和B：爱丽丝(洗衣妇)是寡妇')
  })

  it('still parses legacy &player mentions in existing historical logs', () => {
    const segs = parseLogText('&A告知&爱丽丝是@寡妇', {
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
        player: shortAndOverlapPlayers[4],
        role: roles[1],
        raw: '&爱丽丝',
      },
      { kind: 'text', value: '是' },
      { kind: 'role', role: roles[0], raw: '@寡妇' },
    ])
  })

  it('leaves unmatched # as plain text', () => {
    expect(
      parseLogText('提及#不存在的玩家与#', {
        roles,
        players: shortAndOverlapPlayers,
      }),
    ).toEqual([{ kind: 'text', value: '提及#不存在的玩家与#' }])
  })

  it('detects active # and @ mentions, guards @# / [# tokens, and inserts #playerName cleanly', () => {
    expect(activePlayerMentionAt('得知#爱', 4)).toEqual({
      start: 2,
      query: '爱',
    })
    expect(activeComposerMentionAt('得知#爱', 4)).toEqual({
      kind: 'player',
      start: 2,
      query: '爱',
    })
    expect(activeComposerMentionAt('#A得知@寡', 6)).toEqual({
      kind: 'role',
      start: 4,
      query: '寡',
    })
    expect(activeMentionAt('@寡#A', 4)).toBeNull()
    expect(activeComposerMentionAt('@寡#A', 4)).toEqual({
      kind: 'player',
      start: 2,
      query: 'A',
    })
    expect(insertPlayerMention('得知#爱', 4, '爱丽丝')).toEqual({
      value: '得知#爱丽丝',
      cursor: 6,
    })
    // Guard against @#playerId, [#RRGGBB| color prefix, and & (no longer triggers)
    expect(activePlayerMentionAt('@#player-a', 10)).toBeNull()
    expect(activePlayerMentionAt('@#player-a#爱', 12)).toEqual({
      start: 10,
      query: '爱',
    })
    expect(activePlayerMentionAt('[#9E2A2B|重点', 11)).toBeNull()
    expect(activePlayerMentionAt('[#9E2A2B|#爱', 11)).toEqual({
      start: 9,
      query: '爱',
    })
    expect(activePlayerMentionAt('得知&爱', 4)).toBeNull()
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

describe('inline custom text coloring', () => {
  it('exposes mineral presets and normalizes hex values', () => {
    expect(TEXT_COLOR_PRESETS.length).toBeGreaterThanOrEqual(6)
    for (const preset of TEXT_COLOR_PRESETS) {
      expect(normalizeTextColorHex(preset.hex)).toBe(preset.hex)
    }
    expect(normalizeTextColorHex('a46408')).toBe('#A46408')
    expect(normalizeTextColorHex('bad')).toBeNull()
  })

  it('parses [#RRGGBB|...] while keeping @role, #player, and @#id in their own colors and leaving bare names as colored text', () => {
    const raw =
      '这是[#9e2a2b|重点：@#player-a 伪装成 @寡妇 并拉拢 #卡罗 发言]之后的结果。'
    const segs = parseLogText(raw, { roles, players })
    expect(segs).toEqual([
      { kind: 'text', value: '这是' },
      { kind: 'text', value: '重点：', color: '#9E2A2B' },
      {
        kind: 'player',
        player: players[0],
        role: roles[1],
        raw: '@#player-a',
      },
      { kind: 'text', value: ' 伪装成 ', color: '#9E2A2B' },
      { kind: 'role', role: roles[0], raw: '@寡妇' },
      { kind: 'text', value: ' 并拉拢 ', color: '#9E2A2B' },
      {
        kind: 'player',
        player: players[2],
        role: undefined,
        raw: '#卡罗',
      },
      { kind: 'text', value: ' 发言', color: '#9E2A2B' },
      { kind: 'text', value: '之后的结果。' },
    ])
    expect(stripTextColorMarkup(raw)).toBe(
      '这是重点：@#player-a 伪装成 @寡妇 并拉拢 #卡罗 发言之后的结果。',
    )
    expect(expandLogTextPlain(raw, { roles, players })).toBe(
      '这是重点：爱丽丝(洗衣妇) 伪装成 寡妇 并拉拢 卡罗 发言之后的结果。',
    )
    expect(parseLogText('[#9e2a2b|爱丽丝普通发言]', { roles, players })).toEqual([
      { kind: 'text', value: '爱丽丝普通发言', color: '#9E2A2B' },
    ])
  })

  it('keeps adjacent colored text merged only when colors match and falls back safely on malformed tags', () => {
    const segs = parseLogText('[#9E2A2B|红1][#9e2a2b|红2][#1D56A3|蓝][#ZZZ|坏]', {
      roles,
      players: [],
    })
    expect(segs).toEqual([
      { kind: 'text', value: '红1红2', color: '#9E2A2B' },
      { kind: 'text', value: '蓝', color: '#1D56A3' },
      { kind: 'text', value: '[#ZZZ|坏]' },
    ])
  })

  it('applies, replaces in-place, splits sub-ranges, clears colors, and handles brackets cleanly', () => {
    // Plain wrap keeps selection on inner text
    const r1 = applyTextColorToRange('他说这是真话', 2, 6, '#9e2a2b')
    expect(r1).toEqual({ value: '他说[#9E2A2B|这是真话]', start: 11, end: 15 })

    // Re-applying immediately without re-selecting updates color in place
    const r2 = applyTextColorToRange(r1.value, r1.start, r1.end, '#1D56A3')
    expect(r2).toEqual({ value: '他说[#1D56A3|这是真话]', start: 11, end: 15 })

    // Sub-range split inside existing span avoids nested markup
    const r3 = applyTextColorToRange('他说[#1D56A3|ABCDEF]', 13, 15, '#9E2A2B')
    expect(r3.value).toBe('他说[#1D56A3|AB][#9E2A2B|CD][#1D56A3|EF]')
    expect(r3.value.slice(r3.start, r3.end)).toBe('CD')

    // Cross-span selection strips interior tags and keeps uncolored outer parts
    const r4 = applyTextColorToRange(
      '[#1D56A3|ABCD]中[#9E2A2B|EFGH]',
      11,
      26,
      '#166E4C',
    )
    expect(r4.value).toBe('[#1D56A3|AB][#166E4C|CD中EF][#9E2A2B|GH]')
    expect(r4.value.slice(r4.start, r4.end)).toBe('CD中EF')

    // Partial clear preserves un-selected ends
    const clearedPartial = clearTextColorInRange(
      '[#9E2A2B|ABCDEF]',
      11,
      13,
    )
    expect(clearedPartial.value).toBe('[#9E2A2B|AB]CD[#9E2A2B|EF]')
    expect(clearedPartial.value.slice(clearedPartial.start, clearedPartial.end)).toBe(
      'CD',
    )

    // Caret-based clear unwraps entire containing span
    expect(clearTextColorInRange('前[#9E2A2B|高亮]后', 11, 11)).toEqual({
      value: '前高亮后',
      start: 1,
      end: 3,
    })

    // Bracket-safe wrapping preserves literal `]` without breaking tag syntax
    const bracketRes = applyTextColorToRange('a]b', 0, 3, '#9E2A2B')
    expect(bracketRes.value).toBe('[#9E2A2B|a]][#9E2A2B|b]')
    expect(stripTextColorMarkup(bracketRes.value)).toBe('a]b')
    expect(applyTextColorToRange('a  b', 1, 3, '#9E2A2B')).toEqual({
      value: 'a  b',
      start: 1,
      end: 3,
    })
    expect(hasTextColorInRange('前[#9E2A2B|高亮]后', 10, 12)).toBe(true)
    expect(activeTextColorInRange('前[#9E2A2B|高亮]后', 10, 12)).toBe('#9E2A2B')
  })

  it('closes @/# mention detection on brackets and avoids duplicate comma after colored punctuation', () => {
    expect(activeMentionAt('[#9E2A2B|@小恶魔]之后', 18)).toBeNull()
    expect(activePlayerMentionAt('[#9E2A2B|#爱丽丝]之后', 18)).toBeNull()
    expect(
      composeCustomTextLog({
        actorName: playerMentionToken('player-a'),
        actionId: 'visit-storyteller',
        text: '[#9E2A2B|，询问了关键规则]',
      }),
    ).toBe(`${playerMentionToken('player-a')}拜访了说书人[#9E2A2B|，询问了关键规则]`)
  })
})

describe('multi-actor and custom action composition', () => {
  it('joins multiple actors with 顿号 across built-in actions and free text', () => {
    expect(
      composeCustomTextLog({
        actorNames: [playerMentionToken('player-a'), playerMentionToken('player-b')],
        actionId: 'visit-storyteller',
        text: '一起核对能力',
      }),
    ).toBe(
      `${playerMentionToken('player-a')}、${playerMentionToken('player-b')}拜访了说书人，一起核对能力`,
    )

    expect(
      composeCustomTextLog({
        actorNames: ['A', '', 'B'],
        actionId: 'choose',
        targetNames: ['C', 'D'],
      }),
    ).toBe('A、B选择了C、D')

    expect(
      composeCustomTextLog({
        actorNames: ['A', 'B'],
        actionId: '',
        text: '私下交换了身份',
      }),
    ).toBe('A、B私下交换了身份')
  })

  it('wraps custom action in default yellow font and parses cleanly with @/# mentions', () => {
    const composed = composeCustomTextLog({
      actorNames: [playerMentionToken('player-a'), playerMentionToken('player-b')],
      actionId: CUSTOM_ACTION_OPTION_ID,
      customActionText: '悄悄告诉',
      targetNames: [playerMentionToken('player-c')],
      text: '：@寡妇 在场，注意 #爱丽丝',
    })
    expect(composed).toBe(
      `${playerMentionToken('player-a')}、${playerMentionToken('player-b')}[${CUSTOM_ACTION_DEFAULT_COLOR}|悄悄告诉]${playerMentionToken('player-c')}：@寡妇 在场，注意 #爱丽丝`,
    )

    const segs = parseLogText(composed, { roles, players })
    expect(segs.find((s) => s.kind === 'text' && s.value === '悄悄告诉')).toEqual({
      kind: 'text',
      value: '悄悄告诉',
      color: CUSTOM_ACTION_DEFAULT_COLOR,
    })
    expect(expandLogTextPlain(composed, { roles, players })).toBe(
      '爱丽丝(洗衣妇)、鲍勃(寡妇)悄悄告诉卡罗：寡妇 在场，注意 爱丽丝(洗衣妇)',
    )
  })

  it('supports custom color override, plain-text clearing, and actorless custom actions', () => {
    expect(
      composeCustomTextLog({
        actorNames: ['A'],
        actionId: CUSTOM_ACTION_OPTION_ID,
        customActionText: '发动能力',
        customActionColor: '#dc2626',
        targetNames: ['B'],
      }),
    ).toBe('A[#DC2626|发动能力]B')

    expect(
      composeCustomTextLog({
        actorNames: ['A'],
        actionId: CUSTOM_ACTION_OPTION_ID,
        customActionText: '发动能力',
        customActionColor: '',
        targetNames: ['B'],
      }),
    ).toBe('A发动能力B')

    expect(
      composeCustomTextLog({
        actorNames: [],
        actionId: CUSTOM_ACTION_OPTION_ID,
        customActionText: '全场提示：',
        targetNames: [],
        text: '讨论还剩2分钟',
      }),
    ).toBe(`[${CUSTOM_ACTION_DEFAULT_COLOR}|全场提示：]讨论还剩2分钟`)

    // Empty custom action text falls back smoothly without injecting empty tags
    expect(
      composeCustomTextLog({
        actorNames: ['A'],
        actionId: CUSTOM_ACTION_OPTION_ID,
        customActionText: '   ',
        text: '保持沉默',
      }),
    ).toBe('A保持沉默')
  })
})

describe('customTextCompose English & bilingual mentions', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('composes English custom text actions and expands bilingual mentions', () => {
    setAppLocale('en', { persist: false })
    const composed = composeCustomTextLog(
      {
        actorName: 'Alice',
        actionId: 'poison',
        targetNames: ['Bob'],
      },
      'en',
    )
    expect(composed).toBe('Alice caused Bob to become poisoned')

    const customColon = composeCustomTextLog(
      {
        actorName: '@#p1',
        actionId: 'learn',
        text: '1 evil neighbor',
      },
      'en',
    )
    expect(customColon).toBe('@#p1 learned: 1 evil neighbor')

    const parsedCross = parseLogText('@Washerwoman checked 阿徒', {
      roles: [{ id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' }],
      players: [{ id: 'p1', name: '阿徒', roleId: 'washerwoman', seatIndex: 0 }],
    })
    expect(parsedCross.some((s) => s.kind === 'role' && s.role.id === 'washerwoman')).toBe(
      true,
    )
    expect(
      expandLogTextPlain(
        '@#p1 checked @洗衣妇',
        {
          roles: [{ id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' }],
          players: [{ id: 'p1', name: 'Alice', roleId: 'washerwoman', seatIndex: 0 }],
        },
        'en',
      ),
    ).toBe('Alice(Washerwoman) checked Washerwoman')

    expect(normalizeCustomAlignmentLabel('Neutral', 'en')).toBe('Neutral')
    expect(normalizeCustomAlignmentLabel('good team', 'en')).toBe('Good')
  })
})

describe('double-at (@@roleId / @@roleName) demon bluffs & role token parsing', () => {
  const bluffRoles: RoleDef[] = [
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
    { id: 'chef', name: '厨师', faction: 'townsfolk', source: 'official' },
    { id: 'butler', name: '管家', faction: 'outsider', source: 'official' },
    { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
    { id: 'impostor', name: '伪装者', faction: 'demon', source: 'user' },
    { id: '自制旅人', name: '自制旅人', faction: 'traveler', source: 'user' },
  ]

  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('parses @@roleId for official English IDs, respects ASCII word boundaries, and handles Chinese custom IDs', () => {
    const segs = parseLogText('恶魔伪装：@@washerwoman、@@chef、@@butler。', {
      roles: bluffRoles,
      players: [],
    })
    expect(segs).toEqual([
      { kind: 'text', value: '恶魔伪装：' },
      { kind: 'role', role: bluffRoles[0], raw: '@@washerwoman' },
      { kind: 'text', value: '、' },
      { kind: 'role', role: bluffRoles[1], raw: '@@chef' },
      { kind: 'text', value: '、' },
      { kind: 'role', role: bluffRoles[2], raw: '@@butler' },
      { kind: 'text', value: '。' },
    ])
    expect(
      expandLogTextPlain('恶魔伪装：@@washerwoman、@@chef、@@butler。', {
        roles: bluffRoles,
        players: [],
      }),
    ).toBe('恶魔伪装：洗衣妇、厨师、管家。')

    // Case-insensitive + longest-first + ASCII boundary prevents `@@imp` from slicing `@@impostor`
    const boundarySegs = parseLogText('@@IMPOSTOR 与 @@imp 以及 @@自制旅人 和 @@洗衣妇', {
      roles: bluffRoles,
      players: [],
    })
    const matchedRoleIds = boundarySegs
      .filter((s) => s.kind === 'role')
      .map((s) => s.role.id)
    expect(matchedRoleIds).toEqual(['impostor', 'imp', '自制旅人', 'washerwoman'])

    // Unknown ASCII prefix like `@@impostor_extra` must not be partially matched as `@@imp` or `@@impostor`
    const unmatched = parseLogText('@@impostor_extra', {
      roles: bluffRoles,
      players: [],
    })
    expect(unmatched).toEqual([{ kind: 'text', value: '@@impostor_extra' }])
  })

  it('falls back to official Fabled/Loric wikiSpecialRoles catalog when @@id is not in script.roles', () => {
    const segs = parseLogText('@@ferryman：在最后一天，所有死亡玩家重获投票标记。', {
      roles: bluffRoles, // ferryman is NOT in script.roles
      players: [],
    })
    expect(segs[0]).toMatchObject({
      kind: 'role',
      raw: '@@ferryman',
      role: { id: 'ferryman', name: '摆渡人', faction: 'fabled', source: 'official' },
    })
    expect(
      expandLogTextPlain(
        '@@ferryman：在最后一天，所有死亡玩家重获投票标记。',
        { roles: bluffRoles, players: [] },
        'zh-CN',
      ),
    ).toBe('摆渡人：在最后一天，所有死亡玩家重获投票标记。')
    expect(
      expandLogTextPlain(
        '@@ferryman: On the final day, all dead players regain their vote token.',
        { roles: bluffRoles, players: [] },
        'en',
      ),
    ).toBe('Ferryman: On the final day, all dead players regain their vote token.')
  })
})


