import { describe, expect, it } from 'vitest'
import {
  appendEvent,
  AWARD_GRANT_EVENT_PAYLOAD_KEY,
  readEventAwardGrant,
  readMatchPlayerAwards,
  removeEvent,
  removePlayer,
  replaceMatchOpeningSetup,
  setMatchPlayerAwards,
  toggleMatchPlayerAward,
  updateMatchPlayerAwardNote,
  type CustomAwardDef,
  type Match,
} from '@/domain'
import { buildExportDocument } from './exportLayout'
import {
  AWARD_ICON_IDS,
  groupMatchAwards,
  mergeCustomAwardDefs,
  normalizeAwardIcon,
  normalizeAwardTone,
  resolveMatchAwardDisplay,
  sanitizeCustomAwardDefs,
} from './customAwards'

function makeMatch(): Match {
  return {
    schemaVersion: 1,
    id: 'm1',
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-19T10:00:00.000Z',
    title: '测试局',
    script: { origin: { kind: 'official-library', editionId: 'tb' }, id: 'tb', name: '暗流涌动', roles: [] },
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: [
      { id: 'p1', seatIndex: 0, name: '小明' },
      { id: 'p2', seatIndex: 1, name: '小红' },
    ],
    phases: [{ id: 'ph1', kind: 'setup', index: 1 }],
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

describe('customAwards & match playerAwards mutations', () => {
  it('sanitizes award definitions, normalizes invalid tones, and deduplicates IDs', () => {
    const cleaned = sanitizeCustomAwardDefs([
      { id: 'a1', name: '  MVP\n超长标题超过十六个字符测试截断啦啦啦  ', tone: 'invalid', description: ' 关键发挥 ' },
      { id: 'a1', name: '重复', tone: 'crimson' },
      { id: '', name: '无ID', tone: 'sage' },
      { id: 'a2', name: '   ', tone: 'plum' },
      { id: 'a3', name: '最犯罪', tone: 'crimson' },
    ])
    expect(cleaned).toHaveLength(2)
    expect(cleaned[0]?.id).toBe('a1')
    expect(cleaned[0]?.name.length).toBeLessThanOrEqual(16)
    expect(cleaned[0]?.tone).toBe('brass')
    expect(cleaned[0]?.description).toBe('关键发挥')
    expect(cleaned[1]).toMatchObject({ id: 'a3', name: '最犯罪', tone: 'crimson' })
    expect(normalizeAwardTone('sage')).toBe('sage')
    expect(normalizeAwardTone('neon')).toBe('brass')
  })

  it('merges incoming backup awards under skip and overwrite policies', () => {
    const existing: CustomAwardDef[] = [
      { id: 'a1', name: 'MVP', tone: 'brass', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    ]
    const incoming: CustomAwardDef[] = [
      { id: 'a1', name: '全场MVP', tone: 'crystal', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z' },
      { id: 'a2', name: '最犯罪', tone: 'crimson', createdAt: '2026-02-01T00:00:00Z', updatedAt: '2026-02-01T00:00:00Z' },
    ]

    const skipped = mergeCustomAwardDefs(existing, incoming, 'skip')
    expect(skipped).toMatchObject({ addedCount: 1, overwrittenCount: 0, skippedCount: 1 })
    expect(skipped.merged[0]?.name).toBe('MVP')
    expect(skipped.merged[1]?.name).toBe('最犯罪')

    const overwritten = mergeCustomAwardDefs(existing, incoming, 'overwrite')
    expect(overwritten).toMatchObject({ addedCount: 1, overwrittenCount: 1, skippedCount: 0 })
    expect(overwritten.merged[0]).toMatchObject({ name: '全场MVP', tone: 'crystal' })
  })

  it('supports ties, multi-awards per player, orphan pruning on removePlayer, and reset on opening import', () => {
    const mvp = { id: 'mvp', name: 'MVP', tone: 'brass' as const }
    const thrower = { id: 'throw', name: '最犯罪', tone: 'crimson' as const }

    let match = makeMatch()
    match = toggleMatchPlayerAward(match, { award: mvp, playerId: 'p1' })
    match = toggleMatchPlayerAward(match, { award: mvp, playerId: 'p2' })
    match = toggleMatchPlayerAward(match, { award: thrower, playerId: 'p1' })
    expect(readMatchPlayerAwards(match)).toHaveLength(3)

    // Toggle off p2's MVP
    match = toggleMatchPlayerAward(match, { award: mvp, playerId: 'p2' })
    expect(readMatchPlayerAwards(match).map((e) => `${e.awardId}:${e.playerId}`)).toEqual([
      'mvp:p1',
      'throw:p1',
    ])

    // Removing p1 prunes p1's awards and deletes empty meta key
    const afterRemove = removePlayer(match, 'p1')
    expect(readMatchPlayerAwards(afterRemove)).toEqual([])
    expect(afterRemove.meta?.playerAwards).toBeUndefined()

    // Filtering out unknown seat IDs in setMatchPlayerAwards
    const filtered = setMatchPlayerAwards(match, [
      { awardId: 'mvp', playerId: 'p1', snapshotName: 'MVP', snapshotTone: 'brass' },
      { awardId: 'mvp', playerId: 'ghost', snapshotName: 'MVP', snapshotTone: 'brass' },
    ])
    expect(readMatchPlayerAwards(filtered)).toHaveLength(1)

    // Replacing opening setup clears stale playerAwards
    const replaced = replaceMatchOpeningSetup(match, {
      players: [{ name: '新玩家1' }, { name: '新玩家2' }],
    })
    expect(readMatchPlayerAwards(replaced)).toEqual([])
  })

  it('resolves live template rename/recolor and falls back to snapshot when deleted', () => {
    const entry = {
      awardId: 'a1',
      playerId: 'p1',
      snapshotName: '旧名',
      snapshotTone: 'brass' as const,
    }
    const liveMap = new Map<string, CustomAwardDef>([
      [
        'a1',
        {
          id: 'a1',
          name: '新名',
          tone: 'crystal',
          description: '实时说明',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-02-01T00:00:00Z',
        },
      ],
    ])
    expect(resolveMatchAwardDisplay(entry, liveMap)).toEqual({
      awardId: 'a1',
      name: '新名',
      tone: 'crystal',
      icon: 'medal',
      description: '实时说明',
      archived: false,
    })
    expect(resolveMatchAwardDisplay(entry, new Map())).toEqual({
      awardId: 'a1',
      name: '旧名',
      tone: 'brass',
      icon: 'medal',
      archived: true,
    })

    // Snapshot icon & description survive when template is absent (e.g. SharePage)
    const snapEntry = {
      awardId: 'deleted-1',
      playerId: 'p1',
      snapshotName: '小猪王',
      snapshotTone: 'plum' as const,
      snapshotIcon: 'pig' as const,
      snapshotDescription: '全场最下饭',
    }
    expect(resolveMatchAwardDisplay(snapEntry, new Map())).toEqual({
      awardId: 'deleted-1',
      name: '小猪王',
      tone: 'plum',
      icon: 'pig',
      description: '全场最下饭',
      archived: true,
    })
  })

  it('validates all 10 copperplate icons including pig and clown and groups awards with blind-mode role hiding', () => {
    expect(AWARD_ICON_IDS).toContain('pig')
    expect(AWARD_ICON_IDS).toContain('clown')
    expect(AWARD_ICON_IDS).toHaveLength(10)
    expect(normalizeAwardIcon('pig')).toBe('pig')
    expect(normalizeAwardIcon('clown')).toBe('clown')
    expect(normalizeAwardIcon('unknown')).toBe('medal')

    const sanitized = sanitizeCustomAwardDefs([
      { id: 'pig-id', name: '小猪', tone: 'crimson', icon: 'pig', description: '可爱背锅' },
      { id: 'clown-id', name: '小丑', tone: 'plum', icon: 'clown', description: '极限反转' },
      { id: 'bad-icon', name: '旧项', tone: 'brass', icon: 'laser' },
    ])
    expect(sanitized[0]?.icon).toBe('pig')
    expect(sanitized[1]?.icon).toBe('clown')
    expect(sanitized[2]?.icon).toBeUndefined()

    const match: Match = {
      ...makeMatch(),
      script: {
        origin: { kind: 'official-library', editionId: 'tb' },
        id: 'tb',
        name: '暗流涌动',
        roles: [{ id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' }],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: '小明', roleId: 'imp' },
        { id: 'p2', seatIndex: 1, name: '小红' },
      ],
    }
    const granted = toggleMatchPlayerAward(match, {
      award: { id: 'pig-id', name: '小猪', tone: 'crimson', icon: 'pig', description: '可爱背锅' },
      playerId: 'p1',
      note: '首夜自刀',
    })
    const groups = groupMatchAwards(granted, [], 'zh-CN')
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({
      awardId: 'pig-id',
      icon: 'pig',
      description: '可爱背锅',
      archived: true,
    })
    expect(groups[0]?.recipients[0]).toMatchObject({
      playerName: '小明',
      note: '首夜自刀',
      role: { id: 'imp' },
    })

    // Blind-masked match hides recipient role while keeping name, icon, description, and note
    const blindMatch: Match = {
      ...granted,
      players: granted.players.map((p) => ({ ...p, roleId: undefined })),
    }
    const blindGroups = groupMatchAwards(blindMatch, [], 'zh-CN')
    expect(blindGroups[0]?.recipients[0]?.role).toBeUndefined()
    expect(blindGroups[0]?.recipients[0]?.note).toBe('首夜自刀')

    // Export document includes/excludes awards based on showMatchAwards
    const docOn = buildExportDocument(granted, { showMatchAwards: true }, 'zh-CN', [])
    expect(docOn.awards).toHaveLength(1)
    const docOff = buildExportDocument(granted, { showMatchAwards: false }, 'zh-CN', [])
    expect(docOff.awards).toBeUndefined()
  })

  it('keeps timeline awardGrant events and match.meta.playerAwards bidirectionally synced', () => {
    let match = makeMatch()
    const grantEvent = {
      id: 'ev-award-1',
      typeId: 'announce',
      phaseId: 'ph1',
      at: '2026-12-22T01:00:00.000Z',
      payload: {
        [AWARD_GRANT_EVENT_PAYLOAD_KEY]: {
          awardId: 'clown-id',
          playerId: 'p1',
          snapshotName: '小丑',
          snapshotTone: 'plum',
          snapshotIcon: 'clown',
          snapshotDescription: '全场节目效果拉满',
          note: '白天跳小恶魔',
        },
      },
      text: '说书人向 @#p1 颁发了成就[#5E4266|【小丑】]：白天跳小恶魔。',
    }
    match = appendEvent(match, grantEvent)
    expect(readMatchPlayerAwards(match)).toEqual([
      {
        awardId: 'clown-id',
        playerId: 'p1',
        snapshotName: '小丑',
        snapshotTone: 'plum',
        snapshotIcon: 'clown',
        snapshotDescription: '全场节目效果拉满',
        note: '白天跳小恶魔',
      },
    ])

    // Editing note updates both meta entry and linked event payload
    match = updateMatchPlayerAwardNote(match, {
      awardId: 'clown-id',
      playerId: 'p1',
      note: '全场最佳演技',
    })
    expect(readMatchPlayerAwards(match)[0]?.note).toBe('全场最佳演技')
    expect(readEventAwardGrant(match.events[0]!)?.note).toBe('全场最佳演技')

    // Toggling off in modal removes linked grant event as well
    const toggledOff = toggleMatchPlayerAward(match, {
      award: { id: 'clown-id', name: '小丑', tone: 'plum', icon: 'clown' },
      playerId: 'p1',
    })
    expect(readMatchPlayerAwards(toggledOff)).toEqual([])
    expect(toggledOff.events).toHaveLength(0)

    // Deleting the last linked grant event revokes the award in meta
    const afterRemoveEvent = removeEvent(match, 'ev-award-1')
    expect(readMatchPlayerAwards(afterRemoveEvent)).toEqual([])
    expect(afterRemoveEvent.events).toHaveLength(0)
  })
})
