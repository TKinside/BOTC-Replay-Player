import { describe, expect, it } from 'vitest'
import {
  clearMatchQueued,
  clearPreferencesDirty,
  clearScriptQueued,
  countPendingSyncItems,
  createEmptyUserSyncMeta,
  markMatchDeleted,
  markMatchDirty,
  markPreferencesDirty,
  markScriptDeleted,
  markScriptDirty,
} from './syncStateStorage'

describe('syncStateStorage helpers', () => {
  it('transitions dirty and deleted queues without duplicate IDs', () => {
    let meta = createEmptyUserSyncMeta()
    meta = markMatchDirty(meta, 'm1')
    meta = markMatchDirty(meta, 'm1')
    meta = markScriptDirty(meta, 's1')
    meta = markPreferencesDirty(meta)
    expect(countPendingSyncItems(meta)).toBe(3)

    meta = markMatchDeleted(meta, 'm1')
    expect(meta.dirtyMatchIds).toEqual([])
    expect(meta.deletedMatchIds).toEqual(['m1'])

    meta = clearMatchQueued(meta, 'm1', 2)
    expect(meta.matchVersions.m1).toBe(2)

    meta = markScriptDeleted(meta, 's1')
    meta = clearScriptQueued(meta, 's1', 0)
    expect(meta.scriptVersions.s1).toBeUndefined()

    meta = clearPreferencesDirty(meta, 4)
    expect(meta.preferencesVersion).toBe(4)
    expect(countPendingSyncItems(meta)).toBe(0)
  })
})
