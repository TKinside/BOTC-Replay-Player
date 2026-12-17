import { describe, expect, it } from 'vitest'
import type { SavedCustomScript, ScriptSnapshot } from '@/domain'
import {
  attachSavedScriptLink,
  compareScriptSnapshots,
  computeScriptContentFingerprint,
  findBestMatchingSavedScript,
  formatScriptNameWithVersion,
  getSavedScriptContentHash,
  groupSavedCustomScripts,
  normalizeScriptVersion,
  resolveScriptVersion,
  suggestNextVersionLabel,
} from './scriptVersioning'

function makeSnapshot(
  name: string,
  roles: ScriptSnapshot['roles'],
  opts: Partial<ScriptSnapshot> = {},
): ScriptSnapshot {
  return {
    origin: { kind: 'townsquare-json' },
    id: opts.id ?? name,
    name,
    roles,
    version: opts.version,
    meta: opts.meta,
  }
}

function makeSaved(
  id: string,
  name: string,
  roles: ScriptSnapshot['roles'],
  opts: Partial<SavedCustomScript> = {},
): SavedCustomScript {
  const snapshot =
    opts.snapshot ??
    makeSnapshot(name, roles, {
      id,
      version: opts.version,
    })
  return {
    id,
    name,
    version: opts.version ?? snapshot.version,
    contentHash: opts.contentHash ?? computeScriptContentFingerprint(snapshot),
    pinned: opts.pinned ?? false,
    createdAt: opts.createdAt ?? '2026-12-01T00:00:00.000Z',
    updatedAt: opts.updatedAt ?? '2026-12-01T00:00:00.000Z',
    lastUsedAt: opts.lastUsedAt,
    snapshot,
  }
}

const BASE_ROLES: ScriptSnapshot['roles'] = [
  {
    id: 'washerwoman',
    name: '洗衣妇',
    faction: 'townsfolk',
    ability: '首个夜晚得知一名镇民',
    firstNight: 10,
    source: 'official',
  },
  {
    id: 'imp',
    name: '小恶魔',
    faction: 'demon',
    ability: '每个夜晚选择一名玩家死亡',
    otherNight: 24,
    source: 'official',
  },
]

describe('scriptVersioning', () => {
  it('normalizes, resolves, and formats version labels safely', () => {
    expect(normalizeScriptVersion('  v2.1\nrevised  ')).toBe('v2.1 revised')
    expect(normalizeScriptVersion('   ')).toBeUndefined()
    expect(normalizeScriptVersion(3)).toBe('3')
    expect(normalizeScriptVersion('x'.repeat(40))).toHaveLength(24)

    expect(
      resolveScriptVersion(makeSnapshot('测试', BASE_ROLES, { meta: { version: '2026-12' } })),
    ).toBe('2026-12')
    expect(
      resolveScriptVersion(
        makeSnapshot('测试', BASE_ROLES, { version: 'v2', meta: { version: 'v1' } }),
      ),
    ).toBe('v2')

    expect(formatScriptNameWithVersion('无岸异象', 'v2')).toBe('无岸异象 · v2')
    expect(formatScriptNameWithVersion('无岸异象', '  ')).toBe('无岸异象')
  })

  it('produces identical content fingerprints regardless of role order or author, and changes on mechanics edits', () => {
    const snapA = makeSnapshot('无岸异象', BASE_ROLES, { version: 'v1' })
    const snapReordered = makeSnapshot(
      '无岸异象',
      [...BASE_ROLES].reverse(),
      { version: 'v2', meta: { author: 'Someone' } },
    )
    const snapAbilityChanged = makeSnapshot('无岸异象', [
      { ...BASE_ROLES[0]!, ability: '改为首夜查看两名玩家' },
      BASE_ROLES[1]!,
    ])
    const snapAdded = makeSnapshot('无岸异象', [
      ...BASE_ROLES,
      { id: 'baron', name: '男爵', faction: 'minion', source: 'official' },
    ])

    const hashA = computeScriptContentFingerprint(snapA)
    expect(hashA).toMatch(/^[0-9a-f]{16}$/)
    expect(computeScriptContentFingerprint(snapReordered)).toBe(hashA)
    expect(computeScriptContentFingerprint(snapAbilityChanged)).not.toBe(hashA)
    expect(computeScriptContentFingerprint(snapAdded)).not.toBe(hashA)

    const legacySaved: Pick<SavedCustomScript, 'contentHash' | 'snapshot'> = {
      snapshot: snapA,
    }
    expect(getSavedScriptContentHash(legacySaved)).toBe(hashA)
  })

  it('compares script snapshots into added, removed, and field-modified entries', () => {
    const before = makeSnapshot('剧本', BASE_ROLES)
    const after = makeSnapshot('剧本', [
      {
        ...BASE_ROLES[0]!,
        ability: '新能力描述',
        firstNight: 15,
      },
      { id: 'fanggu', name: '方古', faction: 'demon', source: 'official' },
    ])

    const diff = compareScriptSnapshots(before, after)
    expect(diff.hasChanges).toBe(true)
    expect(diff.added.map((r) => r.id)).toEqual(['fanggu'])
    expect(diff.removed.map((r) => r.id)).toEqual(['imp'])
    expect(diff.modified).toHaveLength(1)
    expect(diff.modified[0]?.before.id).toBe('washerwoman')
    expect(diff.modified[0]?.changedFields).toEqual(['ability', 'nightOrder'])

    expect(compareScriptSnapshots(before, before)).toEqual({
      added: [],
      removed: [],
      modified: [],
      unchangedCount: 2,
      hasChanges: false,
    })
  })

  it('suggests incremented or disambiguated version labels', () => {
    const v1 = makeSaved('s1', '剧目', BASE_ROLES, { version: 'v1' })
    const v2 = makeSaved('s2', '剧目', BASE_ROLES, { version: 'v2' })
    expect(suggestNextVersionLabel([v1])).toBe('v2')
    expect(suggestNextVersionLabel([v1, v2])).toBe('v3')
    expect(suggestNextVersionLabel([v1, v2], 'v4.0')).toBe('v4.0')
    expect(suggestNextVersionLabel([v1, v2], 'V2')).toBe('V2 (#2)')
  })

  it('groups same-name versions with primary (pinned > recent) first and resolves matches across 5 tiers', () => {
    const v1 = makeSaved('s-v1', '无岸异象', BASE_ROLES, {
      version: 'v1',
      pinned: true,
      updatedAt: '2026-12-01T00:00:00.000Z',
    })
    const v2Roles: ScriptSnapshot['roles'] = [
      ...BASE_ROLES,
      { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
    ]
    const v2 = makeSaved('s-v2', '无岸异象', v2Roles, {
      version: 'v2',
      pinned: false,
      updatedAt: '2026-12-10T00:00:00.000Z',
    })
    const other = makeSaved('s-other', '其他剧本', BASE_ROLES, {
      updatedAt: '2026-12-12T00:00:00.000Z',
    })

    const groups = groupSavedCustomScripts([v2, other, v1])
    expect(groups).toHaveLength(2)
    expect(groups[0]?.name).toBe('无岸异象')
    expect(groups[0]?.primary.id).toBe('s-v1')
    expect(groups[0]?.versions.map((s) => s.id)).toEqual(['s-v1', 's-v2'])
    expect(groups[0]?.versionCount).toBe(2)

    // 1. savedScriptId wins even if version string omitted
    const linked = attachSavedScriptLink(makeSnapshot('无岸异象', v2Roles), v2)
    expect(linked.version).toBe('v2')
    expect(findBestMatchingSavedScript(linked, [v1, v2])?.id).toBe('s-v2')

    // 2. contentHash match without savedScriptId
    expect(
      findBestMatchingSavedScript(makeSnapshot('无岸异象', v2Roles), [v1, v2])?.id,
    ).toBe('s-v2')

    // 3. explicit version match when roles empty
    expect(
      findBestMatchingSavedScript(
        makeSnapshot('无岸异象', [], { version: 'v2' }),
        [v1, v2],
      )?.id,
    ).toBe('s-v2')

    // 4. role-ID overlap tie-breaker
    expect(
      findBestMatchingSavedScript(
        makeSnapshot('无岸异象', [
          { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
        ]),
        [v1, v2],
      )?.id,
    ).toBe('s-v2')

    // 5. primary fallback when no fingerprint or version matches
    expect(
      findBestMatchingSavedScript(makeSnapshot('无岸异象', []), [v1, v2])?.id,
    ).toBe('s-v1')
  })
})
