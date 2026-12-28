import { afterEach, describe, expect, it } from 'vitest'
import { TROUBLE_BREWING_ROLES } from '@/adapters/script/officialRoles/troubleBrewing'
import type { Match, RoleDef } from '@/domain'
import { setAppLocale } from '@/i18n'
import { deriveLivePlayerStatuses } from './playerStatusSync'
import { derivePlayerTimeline } from './playerTimeline'
import { WIKI_ROLE_INDEX } from './wikiRoleIndex'
import {
  computeRoleTruthHint,
  detectInterferenceWarnings,
} from './abilityTruthHelper'

const TB_BY_ID = new Map(TROUBLE_BREWING_ROLES.map((r) => [r.id, r]))

function makeRole(id: string): RoleDef {
  const tb = TB_BY_ID.get(id)
  if (tb) return tb
  const wiki = WIKI_ROLE_INDEX.roles.find(
    (r) => r.id.toLowerCase() === id.toLowerCase(),
  )
  if (!wiki) throw new Error(`Missing role: ${id}`)
  return {
    id: wiki.id,
    name: wiki.name,
    faction: wiki.faction,
    ability: wiki.ability,
    source: 'official',
  }
}

function makeMatch(
  seats: Array<{ id: string; name: string; roleId: string; overrideId?: string }>,
  events: Match['events'] = [],
  phases: Match['phases'] = [
    { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'n2', kind: 'night', index: 2, label: '第 2 夜' },
  ],
): Match {
  const roleMap = new Map<string, RoleDef>()
  for (const s of seats) {
    roleMap.set(s.roleId, makeRole(s.roleId))
    if (s.overrideId) roleMap.set(s.overrideId, makeRole(s.overrideId))
  }
  for (const r of TROUBLE_BREWING_ROLES) roleMap.set(r.id, r)

  return {
    schemaVersion: 1,
    id: 'm-truth',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    perspective: 'storyteller-omniscient',
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    script: {
      origin: { kind: 'official-library', editionId: 'custom' },
      id: 'custom',
      name: '测试剧本',
      roles: [...roleMap.values()],
    },
    players: seats.map((s, seatIndex) => ({
      id: s.id,
      name: s.name,
      seatIndex,
      roleId: s.roleId,
      ...(s.overrideId ? { cognitiveOverrideRoleId: s.overrideId } : {}),
    })),
    phases,
    events,
  }
}

describe('detectInterferenceWarnings', () => {
  it('flags poisoned, drunk, cognitive override, Vortox, Spy, and Recluse', () => {
    const match = makeMatch(
      [
        { id: 'p1', name: '1号', roleId: 'empath', overrideId: 'drunk' },
        { id: 'p2', name: '2号', roleId: 'recluse' },
        { id: 'p3', name: '3号', roleId: 'spy' },
        { id: 'p4', name: '4号', roleId: 'vortox' },
      ],
      [
        {
          id: 'ev1',
          phaseId: 'n1',
          typeId: 'custom',
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
          statusApply: [
            { playerId: 'p1', op: 'add', statusId: 'poisoned' },
            { playerId: 'p1', op: 'add', statusId: 'drunk' },
          ],
        },
      ],
    )
    const timeline = derivePlayerTimeline(match)
    const live = deriveLivePlayerStatuses(match, timeline)
    const warnings = detectInterferenceWarnings({
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('empath'),
      allPlayers: timeline.latestPlayers,
      roles: match.script.roles,
      liveStatusSync: live,
    })

    expect(warnings.some((w) => w.includes('中毒'))).toBe(true)
    expect(warnings.some((w) => w.includes('醉酒'))).toBe(true)
    expect(warnings.some((w) => w.includes('酒鬼'))).toBe(true)
    expect(warnings.some((w) => w.includes('涡流'))).toBe(true)
    expect(warnings.some((w) => w.includes('间谍'))).toBe(true)
    expect(warnings.some((w) => w.includes('陌客'))).toBe(true)
  })
})

describe('computeRoleTruthHint — core numeric & info roles', () => {
  it('calculates Chef evil adjacent pairs including circular wrap-around', () => {
    const match = makeMatch([
      { id: 'p1', name: '甲', roleId: 'imp' },
      { id: 'p2', name: '乙', roleId: 'chef' },
      { id: 'p3', name: '丙', roleId: 'washerwoman' },
      { id: 'p4', name: '丁', roleId: 'poisoner' },
    ])
    const timeline = derivePlayerTimeline(match)
    const hint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[1]!,
      actorRole: makeRole('chef'),
      allPlayers: timeline.latestPlayers,
    })

    expect(hint?.prefill).toEqual({ kind: 'number', value: '1', suffix: '对相邻邪恶玩家' })
    expect(hint?.summary).toContain('相邻邪恶玩家对数为 1')
  })

  it('calculates Empath alive neighbor evils skipping dead adjacent seats', () => {
    const match = makeMatch(
      [
        { id: 'p1', name: '阿徒', roleId: 'empath' },
        { id: 'p2', name: '小果', roleId: 'washerwoman' },
        { id: 'p3', name: '夜枭', roleId: 'imp' },
        { id: 'p4', name: '四号', roleId: 'librarian' },
        { id: 'p5', name: '五号', roleId: 'poisoner' },
      ],
      [
        {
          id: 'ev-d',
          phaseId: 'n1',
          typeId: 'custom',
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
          text: '@#p2死亡了。',
        },
      ],
    )
    const timeline = derivePlayerTimeline(match)
    const live = deriveLivePlayerStatuses(match, timeline)
    const hint = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('empath'),
      allPlayers: timeline.latestPlayers,
      liveStatusSync: live,
    })

    // Left alive neighbor = p5 (poisoner, evil); right alive neighbor skips dead p2 -> p3 (imp, evil)
    expect(hint?.prefill).toEqual({ kind: 'number', value: '2', suffix: '名邪恶玩家' })
  })

  it('calculates Clockmaker, Oracle, Shugenja, Mathematician, Tea Lady', () => {
    const match = makeMatch(
      [
        { id: 'p1', name: '一', roleId: 'clockmaker' },
        { id: 'p2', name: '二', roleId: 'imp' },
        { id: 'p3', name: '三', roleId: 'shugenja' },
        { id: 'p4', name: '四', roleId: 'poisoner' },
        { id: 'p5', name: '五', roleId: 'tealady' },
        { id: 'p6', name: '六', roleId: 'oracle' },
      ],
      [
        {
          id: 'ev-dead',
          phaseId: 'n1',
          typeId: 'custom',
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
          statusApply: [
            { playerId: 'p4', op: 'add', statusId: 'dead' },
            { playerId: 'p6', op: 'add', statusId: 'poisoned' },
          ],
        },
      ],
    )
    const timeline = derivePlayerTimeline(match)
    const live = deriveLivePlayerStatuses(match, timeline)

    const clockHint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('clockmaker'),
      allPlayers: timeline.latestPlayers,
      liveStatusSync: live,
    })
    expect(clockHint?.prefill).toEqual({ kind: 'number', value: '2', suffix: '步（恶魔与爪牙距离）' })

    const oracleHint = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[5]!,
      actorRole: makeRole('oracle'),
      allPlayers: timeline.latestPlayers,
      liveStatusSync: live,
    })
    expect(oracleHint?.prefill).toEqual({ kind: 'number', value: '1', suffix: '名死亡邪恶玩家' })

    // Shugenja at p3 (index 2): p2(imp) distance=1 CCW, p4(poisoner) distance=1 CW -> tie note
    const shugHint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[2]!,
      actorRole: makeRole('shugenja'),
      allPlayers: timeline.latestPlayers,
      liveStatusSync: live,
    })
    expect(shugHint?.summary).toContain('等距')

    const mathHint = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('mathematician'),
      allPlayers: timeline.latestPlayers,
      liveStatusSync: live,
    })
    expect(mathHint?.summary).toContain('毒/醉/认知覆盖人数：1')

    const teaHint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[4]!,
      actorRole: makeRole('tealady'),
      allPlayers: timeline.latestPlayers,
    })
    expect(teaHint?.summary).toContain('免死未生效')
  })

  it('computes Flowergirl & Town Crier from prior day logs and Undertaker/Cannibal from executions', () => {
    const match = makeMatch(
      [
        { id: 'p1', name: '花女', roleId: 'flowergirl' },
        { id: 'p2', name: '喊街', roleId: 'towncrier' },
        { id: 'p3', name: '送葬', roleId: 'undertaker' },
        { id: 'p4', name: '食人', roleId: 'cannibal' },
        { id: 'p5', name: '鬼子', roleId: 'poisoner' },
        { id: 'p6', name: '恶魔', roleId: 'imp' },
      ],
      [
        {
          id: 'e-vote',
          phaseId: 'd1',
          typeId: 'custom',
          at: '2026-01-01T00:01:00.000Z',
          payload: { voteRecords: [{ voterIds: ['p3', 'p6'] }] },
          text: '@#p5提名了@#p1。@#p3、@#p6投票了。@#p5死于处决。',
        },
      ],
    )
    const timeline = derivePlayerTimeline(match)

    const fg = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('flowergirl'),
      allPlayers: timeline.latestPlayers,
    })
    expect(fg?.prefill).toEqual({ kind: 'yes-no', yesNo: 'yes', note: '今天有恶魔投票' })

    const tc = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[1]!,
      actorRole: makeRole('towncrier'),
      allPlayers: timeline.latestPlayers,
    })
    expect(tc?.prefill).toEqual({ kind: 'yes-no', yesNo: 'yes', note: '今天有爪牙提名' })

    const ut = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[2]!,
      actorRole: makeRole('undertaker'),
      allPlayers: timeline.latestPlayers,
    })
    expect(ut?.prefill).toEqual({
      kind: 'player-and-role',
      playerId: 'p5',
      roleId: 'poisoner',
    })

    const can = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[3]!,
      actorRole: makeRole('cannibal'),
      allPlayers: timeline.latestPlayers,
    })
    expect(can?.summary).toContain('食人族中毒')
  })

  it('does not show Cannibal execution truth hint for custom-ID Ogre (食人魔)', () => {
    const customOgreRole: RoleDef = {
      id: 'shirenmo',
      name: '食人魔',
      faction: 'outsider',
      source: 'script-json',
      ability:
        '在你的首个夜晚，你要选择除你以外的一名玩家：你转变为他的阵营，即使你已醉酒或中毒，但你不知道你转变后的阵营。',
    }
    const customCannibalRole: RoleDef = {
      id: 'shirenzu',
      name: '食人族',
      faction: 'townsfolk',
      source: 'script-json',
      ability:
        '你拥有上个死于处决的玩家的能力。如果该玩家属于邪恶阵营，你中毒直到下个善良玩家死于处决。',
    }
    const match = makeMatch([
      { id: 'p1', name: '一号', roleId: 'ogre' },
      { id: 'p2', name: '二号', roleId: 'cannibal' },
    ])
    match.script.roles = [
      ...match.script.roles.filter((r) => r.id !== 'ogre' && r.id !== 'cannibal'),
      customOgreRole,
      customCannibalRole,
    ]
    match.players = [
      { id: 'p1', seatIndex: 0, name: '一号', roleId: 'shirenmo' },
      { id: 'p2', seatIndex: 1, name: '二号', roleId: 'shirenzu' },
    ]
    const timeline = derivePlayerTimeline(match)

    const ogreHint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: customOgreRole,
      allPlayers: timeline.latestPlayers,
    })
    expect(ogreHint).toBeNull()

    const cannibalHint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[1]!,
      actorRole: customCannibalRole,
      allPlayers: timeline.latestPlayers,
    })
    expect(cannibalHint?.summary).toBe('当前阶段前暂无死于处决的玩家记录')
  })

  it('computes dynamic selected-target hints for Fortune Teller, Seamstress, Chambermaid, Dreamer, Ravenkeeper, Village Idiot, plus roster roles', () => {
    const match = makeMatch([
      { id: 'p1', name: '占卜', roleId: 'fortuneteller' },
      { id: 'p2', name: '裁缝', roleId: 'seamstress' },
      { id: 'p3', name: '侍女', roleId: 'chambermaid' },
      { id: 'p4', name: '筑梦', roleId: 'dreamer' },
      { id: 'p5', name: '守鸦', roleId: 'ravenkeeper' },
      { id: 'p6', name: '村夫', roleId: 'villageidiot' },
      { id: 'p7', name: '醉洗衣', roleId: 'washerwoman', overrideId: 'drunk' },
      { id: 'p8', name: '小恶魔', roleId: 'imp' },
    ])
    const timeline = derivePlayerTimeline(match)

    const ft = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('fortuneteller'),
      allPlayers: timeline.latestPlayers,
      selectedTargetIds: ['p2', 'p8'],
    })
    expect(ft?.prefill).toEqual({ kind: 'yes-no', yesNo: 'yes' })

    const seam = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[1]!,
      actorRole: makeRole('seamstress'),
      allPlayers: timeline.latestPlayers,
      selectedTargetIds: ['p3', 'p8'],
    })
    expect(seam?.prefill).toEqual({ kind: 'yes-no', yesNo: 'no', note: '阵营不同' })

    const cm = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[2]!,
      actorRole: makeRole('chambermaid'),
      allPlayers: timeline.latestPlayers,
      selectedTargetIds: ['p7', 'p8'],
    })
    expect(cm?.prefill).toEqual({ kind: 'number', value: '1', suffix: '名玩家因自身能力被唤醒' })

    const dreamer = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[3]!,
      actorRole: makeRole('dreamer'),
      allPlayers: timeline.latestPlayers,
      selectedTargetIds: ['p8'],
    })
    expect(dreamer?.prefill).toEqual({ kind: 'roles', roleIds: ['imp'] })

    const rk = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[4]!,
      actorRole: makeRole('ravenkeeper'),
      allPlayers: timeline.latestPlayers,
      selectedTargetIds: ['p7'],
    })
    expect(rk?.prefill).toEqual({ kind: 'player-and-role', playerId: 'p7', roleId: 'drunk' })

    const vi = computeRoleTruthHint({
      match,
      phase: match.phases[2]!,
      actorPlayer: timeline.latestPlayers[5]!,
      actorRole: makeRole('villageidiot'),
      allPlayers: timeline.latestPlayers,
      selectedTargetIds: ['p8'],
    })
    expect(vi?.prefill).toEqual({
      kind: 'alignment',
      alignment: 'evil',
      targetPlayerId: 'p8',
    })

    const lib = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('librarian'),
      allPlayers: timeline.latestPlayers,
    })
    expect(lib?.summary).toContain('在场真外来者（1 位）')
  })
})

describe('abilityTruthHelper English support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('produces English truth hints and interference warnings when locale is en', () => {
    setAppLocale('en', { persist: false })
    const match = makeMatch([
      { id: 'p1', name: 'Seat 1', roleId: 'empath', overrideId: 'drunk' },
      { id: 'p2', name: 'Seat 2', roleId: 'imp' },
      { id: 'p3', name: 'Seat 3', roleId: 'oracle' },
      { id: 'p4', name: 'Seat 4', roleId: 'spy' },
    ])
    const timeline = derivePlayerTimeline(match)
    const live = deriveLivePlayerStatuses(match, timeline)

    const warnings = detectInterferenceWarnings({
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('empath'),
      allPlayers: timeline.latestPlayers,
      roles: match.script.roles,
      liveStatusSync: live,
    })
    expect(
      warnings.some((w) => /Drunk/i.test(w) && /no real ability/i.test(w)),
    ).toBe(true)

    const empathHint = computeRoleTruthHint({
      match,
      phase: match.phases[0]!,
      actorPlayer: timeline.latestPlayers[0]!,
      actorRole: makeRole('empath'),
      allPlayers: timeline.latestPlayers,
      liveStatusSync: live,
    })
    expect(empathHint?.prefill).toEqual({
      kind: 'number',
      value: '2',
      suffix: 'evil players',
    })
    expect(empathHint?.summary).toMatch(/Evil/i)
  })
})
