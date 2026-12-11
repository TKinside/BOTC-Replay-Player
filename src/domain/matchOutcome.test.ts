import { afterEach, describe, expect, it } from 'vitest'
import { setAppLocale } from '@/i18n'
import {
  OUTCOME_SOURCE_META_KEY,
  deriveMatchOutcomeFromEvents,
  parseVictoryOutcomeFromText,
  resolveMatchOutcome,
  syncMatchOutcome,
} from './matchOutcome'
import { setMatchOutcome } from './matchMutations'
import type { Match } from './types'

function makeMatch(overrides: Partial<Match> = {}): Match {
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
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [{ id: 'p1', seatIndex: 0, name: '爱丽丝' }],
    phases: [
      { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
      { id: 'night-1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'day-1', kind: 'day', index: 1, label: '第 1 天' },
    ],
    events: [],
    perspective: 'storyteller-omniscient',
    ...overrides,
  }
}

describe('domain/matchOutcome', () => {
  it('parses standard announce-winner templates for good, evil, custom, draw, and bare end', () => {
    expect(parseVictoryOutcomeFromText('游戏结束，善良阵营获胜。')).toEqual({
      winner: 'good',
      kind: 'good',
    })
    expect(parseVictoryOutcomeFromText('游戏结束，邪恶阵营获胜。')).toEqual({
      winner: 'evil',
      kind: 'evil',
    })
    expect(parseVictoryOutcomeFromText('游戏结束，教派阵营获胜。')).toEqual({
      winner: 'other',
      kind: 'custom',
      customLabel: '教派阵营',
      note: '教派阵营',
    })
    expect(parseVictoryOutcomeFromText('游戏结束，本局平局。')).toEqual({
      winner: 'other',
      kind: 'draw',
      note: '平局',
    })
    expect(parseVictoryOutcomeFromText('游戏结束。')).toEqual({
      winner: 'other',
      kind: 'ended',
      note: '已结束',
    })
  })

  it('parses custom-text phrasings and inline color markup', () => {
    expect(
      parseVictoryOutcomeFromText('说书人宣布[#255387|善良阵营获胜]，而非邪恶阵营。'),
    ).toEqual({
      winner: 'good',
      kind: 'good',
    })
    expect(parseVictoryOutcomeFromText('好人获胜！')).toEqual({
      winner: 'good',
      kind: 'good',
    })
    expect(parseVictoryOutcomeFromText('说书人宣布[#CA8A04|邪恶阵营胜利]。')).toEqual({
      winner: 'evil',
      kind: 'evil',
    })
    expect(parseVictoryOutcomeFromText('游戏结束，第三方获胜。')).toEqual({
      winner: 'other',
      kind: 'custom',
      customLabel: '第三方',
      note: '第三方',
    })
    expect(parseVictoryOutcomeFromText('说书人宣布游戏提前终止。')).toEqual({
      winner: 'other',
      kind: 'ended',
      note: '已终止',
    })
  })

  it('does not falsely match negated or hypothetical ability descriptions', () => {
    expect(
      parseVictoryOutcomeFromText('如果只剩三名存活玩家且白天没有人被处决，则你的阵营获胜。'),
    ).toBeNull()
    expect(
      parseVictoryOutcomeFromText('如果你们都存活，善良阵营无法获胜。'),
    ).toBeNull()
    expect(parseVictoryOutcomeFromText('善良阵营未能获胜。')).toBeNull()
    expect(parseVictoryOutcomeFromText('不是邪恶阵营获胜。')).toBeNull()
    expect(parseVictoryOutcomeFromText('爱丽丝选择了鲍勃。')).toBeNull()
  })

  it('follows phase order and lets the latest victory announcement win', () => {
    const match = makeMatch({
      events: [
        {
          id: 'e-day',
          typeId: 'announce',
          phaseId: 'day-1',
          at: '2026-01-01T02:00:00.000Z',
          payload: {},
          text: '游戏结束，善良阵营获胜。',
        },
        {
          id: 'e-night',
          typeId: 'announce',
          phaseId: 'night-1',
          at: '2026-01-01T01:00:00.000Z',
          payload: {},
          text: '游戏结束，邪恶阵营获胜。',
        },
      ],
    })
    // Even though `e-night` is later in array, `day-1` comes after `night-1` in phases.
    expect(deriveMatchOutcomeFromEvents(match)).toEqual({
      winner: 'good',
      kind: 'good',
      eventId: 'e-day',
    })
  })

  it('syncs and clears match.outcome cleanly when events are added or removed', () => {
    const base = makeMatch()
    const withWin = syncMatchOutcome({
      ...base,
      events: [
        {
          id: 'e1',
          typeId: 'announce',
          phaseId: 'day-1',
          at: '2026-01-01T02:00:00.000Z',
          payload: {},
          text: '游戏结束，邪恶阵营获胜。',
        },
      ],
    })
    expect(withWin.outcome).toEqual({ winner: 'evil' })

    const withCustom = syncMatchOutcome({
      ...withWin,
      events: [
        {
          id: 'e2',
          typeId: 'announce',
          phaseId: 'day-1',
          at: '2026-01-01T03:00:00.000Z',
          payload: {},
          text: '游戏结束，教派阵营获胜。',
        },
      ],
    })
    expect(withCustom.outcome).toEqual({ winner: 'other', note: '教派阵营' })

    const reverted = syncMatchOutcome({ ...withCustom, events: [] })
    expect(reverted.outcome).toBeUndefined()
  })

  it('falls back to persisted match.outcome when no victory event is present', () => {
    const legacy = makeMatch({ outcome: { winner: 'good' } })
    expect(resolveMatchOutcome(legacy)).toEqual({
      winner: 'good',
      kind: 'good',
      note: undefined,
    })
  })

  it('respects manual overrides (including manual ongoing) over logs until cleared', () => {
    const logged = syncMatchOutcome({
      ...makeMatch(),
      events: [
        {
          id: 'e1',
          typeId: 'announce',
          phaseId: 'day-1',
          at: '2026-01-01T02:00:00.000Z',
          payload: {},
          text: '游戏结束，善良阵营获胜。',
        },
      ],
    })
    expect(resolveMatchOutcome(logged)?.kind).toBe('good')

    const manualEvil = setMatchOutcome(logged, { winner: 'evil' }, 'manual')
    expect(manualEvil.meta?.[OUTCOME_SOURCE_META_KEY]).toBe('manual')
    expect(resolveMatchOutcome(manualEvil)?.kind).toBe('evil')

    // Subsequent log sync preserves manual override
    const syncedAgain = syncMatchOutcome({
      ...manualEvil,
      events: [...manualEvil.events],
    })
    expect(resolveMatchOutcome(syncedAgain)?.kind).toBe('evil')

    // Manual unset forces ongoing even with victory event present
    const manualOngoing = setMatchOutcome(logged, { winner: 'unset' }, 'manual')
    expect(resolveMatchOutcome(manualOngoing)).toBeNull()

    // Clearing restores log-derived outcome immediately
    const restored = setMatchOutcome(manualOngoing, undefined)
    expect(restored.meta?.[OUTCOME_SOURCE_META_KEY]).toBeUndefined()
    expect(resolveMatchOutcome(restored)?.kind).toBe('good')
  })
})

describe('domain/matchOutcome English victory parsing', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('parses English victory announcements and guards conditional rule text', () => {
    expect(parseVictoryOutcomeFromText('Game over, Good team wins.')).toEqual({
      winner: 'good',
      kind: 'good',
    })
    expect(parseVictoryOutcomeFromText('Evil team wins.')).toEqual({
      winner: 'evil',
      kind: 'evil',
    })
    expect(parseVictoryOutcomeFromText('Game over, Cult alignment wins.')).toEqual({
      winner: 'other',
      kind: 'custom',
      customLabel: 'Cult alignment',
      note: 'Cult alignment',
    })
    expect(parseVictoryOutcomeFromText('Game over, draw.')).toEqual({
      winner: 'other',
      kind: 'draw',
      note: '平局',
    })
    expect(parseVictoryOutcomeFromText('Game over.')).toEqual({
      winner: 'other',
      kind: 'ended',
      note: '已结束',
    })
    expect(
      parseVictoryOutcomeFromText('If only 3 players live, your team wins.'),
    ).toBeNull()
    expect(
      parseVictoryOutcomeFromText('Good team cannot win right now.'),
    ).toBeNull()
  })
})
