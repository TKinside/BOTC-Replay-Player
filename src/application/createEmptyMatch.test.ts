import { describe, expect, it, vi } from 'vitest'
import {
  addPlayer,
  FABLED_AUTO_IMPORT_PAYLOAD_KEY,
  readMatchFabledRoles,
  setMatchFabledRoles,
  setScript,
  type ScriptSnapshot,
} from '@/domain'
import { createEmptyMatch } from './createEmptyMatch'
import { newId } from './ids'

describe('createEmptyMatch', () => {
  it('defaults to empty players and setup-only phase', () => {
    const match = createEmptyMatch()
    expect(match.players).toEqual([])
    expect(match.phases.map((p) => [p.kind, p.index])).toEqual([['setup', 0]])
  })

  it('pre-populates seats and supports setup-and-night1 and night1-only modes', () => {
    const withNight = createEmptyMatch({
      initialSeatNames: ['座位1', '座位2', '  '],
      initialPhaseMode: 'setup-and-night1',
    })
    expect(withNight.players.map((p) => [p.seatIndex, p.name])).toEqual([
      [0, '座位1'],
      [1, '座位2'],
    ])
    expect(withNight.phases.map((p) => [p.kind, p.index, p.label])).toEqual([
      ['setup', 0, '准备阶段'],
      ['night', 1, '第 1 夜'],
    ])

    const directNight = createEmptyMatch({
      initialPhaseMode: 'night1-only',
    })
    expect(directNight.phases.map((p) => [p.kind, p.index])).toEqual([['night', 1]])
  })

  it('falls back cleanly when crypto.randomUUID is unavailable (Hermes)', () => {
    const originalCrypto = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) })
    try {
      const id = newId('match')
      expect(id).toMatch(/^match-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      const match = createEmptyMatch()
      const updated = addPlayer(match, '测试玩家')
      expect(updated.players[0]?.id).toMatch(/^player-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    } finally {
      vi.stubGlobal('crypto', originalCrypto)
    }
  })

  it('auto-imports script Fabled/Loric roles into meta and setup phase logs when enabled and setup phase exists', () => {
    const fabledScript: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'custom-fabled-script',
      name: '带传奇角色剧本',
      roles: [
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
        { id: 'bootlegger', name: '私货商人', faction: 'loric', source: 'script-json' },
        {
          id: 'djinn',
          name: '灯神',
          faction: 'fabled',
          ability: '使用灯神的相克规则。',
          source: 'script-json',
        },
      ],
    }

    // Default (autoImportScriptFabled = true) with setup phase
    const match = createEmptyMatch({
      script: fabledScript,
      locale: 'zh-CN',
    })
    expect(readMatchFabledRoles(match)).toEqual(['bootlegger', 'djinn'])
    expect(match.events).toHaveLength(1)
    expect(match.events[0]?.phaseId).toBe(match.phases[0]?.id)
    expect(match.events[0]?.payload?.[FABLED_AUTO_IMPORT_PAYLOAD_KEY]).toBe(true)
    expect(match.events[0]?.payload?.fabledRoleIds).toEqual(['bootlegger', 'djinn'])
    expect(match.events[0]?.text).toContain('@@bootlegger：')
    expect(match.events[0]?.text).toContain('@@djinn：使用灯神的相克规则。')

    // night1-only has no setup phase -> keeps meta.fabledRoleIds, writes no setup event
    const noSetup = createEmptyMatch({
      script: fabledScript,
      initialPhaseMode: 'night1-only',
      locale: 'zh-CN',
    })
    expect(readMatchFabledRoles(noSetup)).toEqual(['bootlegger', 'djinn'])
    expect(noSetup.events).toEqual([])

    // Disabled explicitly -> skips both meta and setup events
    const disabled = createEmptyMatch({
      script: fabledScript,
      autoImportScriptFabled: false,
      locale: 'zh-CN',
    })
    expect(readMatchFabledRoles(disabled)).toEqual([])
    expect(disabled.events).toEqual([])

    // Domain fabled mutation + script switch filtering/sync
    const manualFabled = setMatchFabledRoles(disabled, ['sentinel', 'djinn', 'sentinel'])
    expect(readMatchFabledRoles(manualFabled)).toEqual(['sentinel', 'djinn'])

    const plainScript: ScriptSnapshot = {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
        { id: 'djinn', name: '灯神', faction: 'fabled', source: 'script-json' },
      ],
    }
    const filteredOnSwitch = setScript(manualFabled, plainScript, {
      clearIncompatibleRoles: true,
    })
    expect(readMatchFabledRoles(filteredOnSwitch)).toEqual(['djinn'])

    const syncedOnSwitch = setScript(disabled, fabledScript, {
      syncScriptFabled: true,
    })
    expect(readMatchFabledRoles(syncedOnSwitch)).toEqual(['bootlegger', 'djinn'])
  })
})
