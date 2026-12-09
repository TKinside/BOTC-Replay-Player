import { describe, expect, it } from 'vitest'
import { createEmptyMatch } from '@/application'
import { addPlayers } from '@/domain'
import {
  buildPrivateChatEventInput,
  computeMajorityVotes,
  matchesLogFilter,
  resolvePhaseAccentTone,
} from './logToolbarUtils'
import { COMPOSER_SNAPSHOT_PAYLOAD_KEY } from './eventComposerSnapshot'

describe('computeMajorityVotes', () => {
  it('computes ceiling half of alive players for official execution majority', () => {
    expect(computeMajorityVotes(0)).toBe(0)
    expect(computeMajorityVotes(1)).toBe(1)
    expect(computeMajorityVotes(2)).toBe(1)
    expect(computeMajorityVotes(5)).toBe(3)
    expect(computeMajorityVotes(6)).toBe(3)
    expect(computeMajorityVotes(9)).toBe(5)
    expect(computeMajorityVotes(10)).toBe(5)
    expect(computeMajorityVotes(12)).toBe(6)
  })
})

describe('resolvePhaseAccentTone', () => {
  it('maps phase kinds to setup/night/day tones', () => {
    expect(resolvePhaseAccentTone('setup')).toBe('setup')
    expect(resolvePhaseAccentTone('night')).toBe('night')
    expect(resolvePhaseAccentTone('day')).toBe('day')
    expect(resolvePhaseAccentTone('end')).toBe('setup')
    expect(resolvePhaseAccentTone(undefined)).toBe('setup')
  })
})

describe('matchesLogFilter', () => {
  it('filters events by player ID, expanded player/role name, and combinations', () => {
    let match = createEmptyMatch({ title: '测试' })
    match = addPlayers(match, ['川流', '豆豉', '墨鱼'])
    const p1 = match.players[0]!
    const p2 = match.players[1]!
    const p3 = match.players[2]!

    const ev1 = {
      id: 'e1',
      phaseId: match.phases[0]!.id,
      typeId: 'announce',
      at: '2026-01-01T00:00:00.000Z',
      text: `@#${p1.id}与@#${p2.id}私聊了：交换首夜信息。`,
      actorPlayerIds: [p1.id],
      targetPlayerIds: [p2.id],
      payload: {},
    }

    expect(
      matchesLogFilter({
        event: ev1,
        match,
        players: match.players,
        query: '',
        playerId: null,
      }),
    ).toBe(true)

    expect(
      matchesLogFilter({
        event: ev1,
        match,
        players: match.players,
        query: '首夜信息',
        playerId: null,
      }),
    ).toBe(true)

    expect(
      matchesLogFilter({
        event: ev1,
        match,
        players: match.players,
        query: '豆豉',
        playerId: p1.id,
      }),
    ).toBe(true)

    expect(
      matchesLogFilter({
        event: ev1,
        match,
        players: match.players,
        query: '',
        playerId: p3.id,
      }),
    ).toBe(false)

    expect(
      matchesLogFilter({
        event: ev1,
        match,
        players: match.players,
        query: '不存在的词',
        playerId: p1.id,
      }),
    ).toBe(false)
  })
})

describe('buildPrivateChatEventInput', () => {
  it('builds private chat text with restorable composerSnapshot and rejects fewer than 2 players', () => {
    let match = createEmptyMatch({ title: '测试' })
    match = addPlayers(match, ['甲', '乙', '丙'])
    const [p1, p2, p3] = match.players
    const phaseId = match.phases[0]!.id

    expect(
      buildPrivateChatEventInput({
        phaseId,
        participantIds: [p1!.id],
        content: '只有一人',
        match,
        players: match.players,
      }),
    ).toBeNull()

    const twoWithBody = buildPrivateChatEventInput({
      phaseId,
      participantIds: [p1!.id, p2!.id, p1!.id],
      content: '讨论首夜信息',
      match,
      players: match.players,
    })
    expect(twoWithBody).not.toBeNull()
    expect(twoWithBody!.text).toBe(`@#${p1!.id}与@#${p2!.id}私聊了：讨论首夜信息。`)
    expect(twoWithBody!.actorPlayerIds).toEqual([p1!.id])
    expect(twoWithBody!.targetPlayerIds).toEqual([p2!.id])
    expect(twoWithBody!.payload?.[COMPOSER_SNAPSHOT_PAYLOAD_KEY]).toBeTruthy()

    const threeEmpty = buildPrivateChatEventInput({
      phaseId,
      participantIds: [p1!.id, p2!.id, p3!.id],
      content: '   ',
      match,
      players: match.players,
    })
    expect(threeEmpty!.text).toBe(`@#${p1!.id}与@#${p2!.id}、@#${p3!.id}私聊了。`)

    const leadingPunct = buildPrivateChatEventInput({
      phaseId,
      participantIds: [p1!.id, p2!.id],
      content: '，互相报角色！',
      match,
      players: match.players,
    })
    expect(leadingPunct!.text).toBe(`@#${p1!.id}与@#${p2!.id}私聊了，互相报角色！`)
  })
})
