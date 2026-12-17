import { describe, expect, it } from 'vitest'
import type { SavedCustomScript, ScriptSnapshot } from '@/domain'
import {
  countScriptFactions,
  exportScriptSnapshotToTownsquareJson,
  extractScriptSummary,
  normalizeScriptNameKey,
  planCustomScriptImport,
  sortSavedCustomScripts,
} from './customScriptLibrary'

function makeSavedScript(
  id: string,
  name: string,
  opts: Partial<SavedCustomScript> = {},
): SavedCustomScript {
  const snapshot: ScriptSnapshot = opts.snapshot ?? {
    origin: { kind: 'townsquare-json' },
    id: id,
    name,
    roles: [
      { id: 'clockmaker', name: '钟表匠', faction: 'townsfolk', source: 'official' },
      { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
    ],
  }
  return {
    id,
    name,
    pinned: opts.pinned ?? false,
    createdAt: opts.createdAt ?? '2026-12-01T00:00:00.000Z',
    updatedAt: opts.updatedAt ?? '2026-12-01T00:00:00.000Z',
    lastUsedAt: opts.lastUsedAt,
    rawJson: opts.rawJson,
    snapshot,
  }
}

describe('customScriptLibrary', () => {
  it('sorts pinned scripts first, then most recently used or updated', () => {
    const a = makeSavedScript('s1', '常规本', {
      updatedAt: '2026-12-02T00:00:00.000Z',
    })
    const b = makeSavedScript('s2', '最近游玩本', {
      updatedAt: '2026-12-01T00:00:00.000Z',
      lastUsedAt: '2026-12-05T00:00:00.000Z',
    })
    const c = makeSavedScript('s3', '置顶老本', {
      pinned: true,
      updatedAt: '2026-11-01T00:00:00.000Z',
    })
    expect(sortSavedCustomScripts([a, b, c]).map((s) => s.id)).toEqual([
      's3',
      's2',
      's1',
    ])
    expect(normalizeScriptNameKey('  Test Script  ')).toBe('test script')
  })

  it('counts factions, strips HTML description, and exports Townsquare JSON cleanly', () => {
    const snap: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'demo',
      name: '新命名剧本',
      author: '说书人',
      logoUrl: 'https://example.com/logo.png',
      roles: [
        { id: 'clockmaker', name: '钟表匠', faction: 'townsfolk', source: 'official' },
        { id: 'mutant', name: '畸形秀演员', faction: 'outsider', source: 'official' },
        { id: 'witch', name: '女巫', faction: 'minion', source: 'official' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
      ],
      meta: { description: '第一句介绍。<br><br>第二句介绍。' },
    }
    expect(extractScriptSummary(snap)).toBe('第一句介绍。 第二句介绍。')
    expect(countScriptFactions(snap.roles)).toEqual({
      townsfolk: 1,
      outsider: 1,
      minion: 1,
      demon: 1,
      traveler: 0,
      other: 0,
    })

    const exported = JSON.parse(exportScriptSnapshotToTownsquareJson(snap))
    expect(exported[0]).toMatchObject({
      id: '_meta',
      name: '新命名剧本',
      logo: 'https://example.com/logo.png',
    })
    expect(exported).toHaveLength(5)
  })

  it('plans backup script imports under skip and overwrite modes by id or name', () => {
    const existing = [
      makeSavedScript('s1', '常玩剧本A', { pinned: true }),
    ]
    const incoming = [
      makeSavedScript('s-other', ' 常玩剧本A ', { updatedAt: '2026-12-10T00:00:00.000Z' }),
      makeSavedScript('s2', '新增剧本B'),
    ]

    const skip = planCustomScriptImport(existing, incoming, 'skip')
    expect(skip).toMatchObject({
      addedCount: 1,
      overwrittenCount: 0,
      skippedCount: 1,
    })

    const overwrite = planCustomScriptImport(existing, incoming, 'overwrite')
    expect(overwrite).toMatchObject({
      addedCount: 1,
      overwrittenCount: 1,
      skippedCount: 0,
    })
    expect(overwrite.toSave[0]?.id).toBe('s1')
    expect(overwrite.toSave[0]?.pinned).toBe(true)
  })

  it('embeds _botcReplayQuickActions in exported JSON and preserves customRoleActions on overwrite import', () => {
    const snap: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 'custom-qa',
      name: '带快捷动作剧本',
      roles: [
        { id: 'clockmaker', name: '钟表匠', faction: 'townsfolk', source: 'official' },
      ],
    }
    const qaMap = {
      clockmaker: [{ id: 'qa-cm', label: '特殊宣告', template: '{actor}宣告了：{text}' }],
    }

    const exportedWithQa = JSON.parse(
      exportScriptSnapshotToTownsquareJson(snap, undefined, qaMap),
    ) as unknown[]
    const meta = exportedWithQa[0] as Record<string, unknown>
    expect(meta._botcReplayQuickActions).toEqual(qaMap)

    const exportedWithRawMeta = JSON.parse(
      exportScriptSnapshotToTownsquareJson(
        snap,
        JSON.stringify([{ id: '_meta', name: 'old', author: 'TK' }, 'clockmaker']),
        qaMap,
      ),
    ) as unknown[]
    expect(exportedWithRawMeta[0]).toEqual({
      id: '_meta',
      name: '带快捷动作剧本',
      author: 'TK',
      _botcReplayQuickActions: qaMap,
    })

    const exportedWithoutQa = JSON.parse(
      exportScriptSnapshotToTownsquareJson(snap, undefined),
    ) as unknown[]
    expect((exportedWithoutQa[0] as Record<string, unknown>)._botcReplayQuickActions).toBeUndefined()

    const existing = [
      makeSavedScript('s1', '测试剧本', { customRoleActions: qaMap }),
    ]
    // Ensure makeSavedScript passes customRoleActions through, or test explicit SavedCustomScript overwrite:
    existing[0] = { ...existing[0], customRoleActions: qaMap }

    const incoming = makeSavedScript('s-new', '测试剧本')
    const plan = planCustomScriptImport(existing, [incoming], 'overwrite')
    expect(plan.toSave[0]?.id).toBe('s1')
    expect(plan.toSave[0]?.customRoleActions).toEqual(qaMap)
  })

  it('round-trips _meta.version on export and lets distinct same-name versions coexist in backup import', () => {
    const v1Snap: ScriptSnapshot = {
      origin: { kind: 'townsquare-json' },
      id: 's-v1',
      name: '同名剧本',
      version: 'v1',
      roles: [
        { id: 'clockmaker', name: '钟表匠', faction: 'townsfolk', source: 'official' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
      ],
    }
    const v2Snap: ScriptSnapshot = {
      ...v1Snap,
      id: 's-v2',
      version: 'v2',
      roles: [
        ...v1Snap.roles,
        { id: 'baron', name: '男爵', faction: 'minion', source: 'official' },
      ],
    }

    const exportedV1 = JSON.parse(
      exportScriptSnapshotToTownsquareJson(v1Snap),
    ) as Array<Record<string, unknown>>
    expect(exportedV1[0]?.version).toBe('v1')

    const clearedVersion = JSON.parse(
      exportScriptSnapshotToTownsquareJson(
        { ...v1Snap, version: undefined },
        JSON.stringify([{ id: '_meta', name: 'old', version: 'v0' }, 'imp']),
      ),
    ) as Array<Record<string, unknown>>
    expect(clearedVersion[0]?.version).toBeUndefined()

    const existing = [
      makeSavedScript('id-v1', '同名剧本', {
        version: 'v1',
        snapshot: v1Snap,
      }),
    ]
    const incomingDiff = makeSavedScript('id-v2', '同名剧本', {
      version: 'v2',
      snapshot: v2Snap,
    })
    const plan = planCustomScriptImport(existing, [incomingDiff], 'overwrite')
    expect(plan.addedCount).toBe(1)
    expect(plan.overwrittenCount).toBe(0)
    expect(plan.toSave[0]?.id).toBe('id-v2')
  })
})
