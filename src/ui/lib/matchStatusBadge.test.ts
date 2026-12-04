import { describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import { resolveMatchStatusBadge } from './matchStatusBadge'

function baseMatch(overrides: Partial<Match> = {}): Match {
  return {
    schemaVersion: 1,
    id: 'm1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [],
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [{ id: 'p1', seatIndex: 0, name: '爱丽丝' }],
    phases: [{ id: 'setup', kind: 'setup', index: 0, label: '准备阶段' }],
    events: [],
    perspective: 'storyteller-omniscient',
    ...overrides,
  }
}

describe('ui/lib/matchStatusBadge', () => {
  it('returns 未添加玩家 when empty and 进行中 when players exist without victory log', () => {
    expect(resolveMatchStatusBadge(baseMatch({ players: [] })).label).toBe(
      '未添加玩家',
    )
    expect(resolveMatchStatusBadge(baseMatch()).label).toBe('进行中')
  })

  it('derives victory badge directly from log events even when match.outcome is absent (legacy matches)', () => {
    const goodBadge = resolveMatchStatusBadge(
      baseMatch({
        events: [
          {
            id: 'e1',
            typeId: 'announce',
            phaseId: 'setup',
            at: '2026-01-01T00:01:00.000Z',
            payload: {},
            text: '游戏结束，善良阵营获胜。',
          },
        ],
      }),
    )
    expect(goodBadge.kind).toBe('good')
    expect(goodBadge.label).toBe('善良阵营胜')

    const evilBadge = resolveMatchStatusBadge(
      baseMatch({
        events: [
          {
            id: 'e1',
            typeId: 'announce',
            phaseId: 'setup',
            at: '2026-01-01T00:01:00.000Z',
            payload: {},
            text: '游戏结束，邪恶阵营获胜。',
          },
        ],
      }),
    )
    expect(evilBadge.kind).toBe('evil')
    expect(evilBadge.label).toBe('邪恶阵营胜')

    const customBadge = resolveMatchStatusBadge(
      baseMatch({
        events: [
          {
            id: 'e1',
            typeId: 'announce',
            phaseId: 'setup',
            at: '2026-01-01T00:01:00.000Z',
            payload: {},
            text: '游戏结束，教派阵营获胜。',
          },
        ],
      }),
    )
    expect(customBadge.kind).toBe('custom')
    expect(customBadge.label).toBe('教派阵营胜')

    const drawBadge = resolveMatchStatusBadge(
      baseMatch({
        events: [
          {
            id: 'e1',
            typeId: 'announce',
            phaseId: 'setup',
            at: '2026-01-01T00:01:00.000Z',
            payload: {},
            text: '游戏结束，本局平局。',
          },
        ],
      }),
    )
    expect(drawBadge.kind).toBe('draw')
    expect(drawBadge.label).toBe('本局平局')
  })
})
