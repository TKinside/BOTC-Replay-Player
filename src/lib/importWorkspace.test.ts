import { describe, expect, it } from 'vitest'
import {
  buildImportedFileRecords,
  buildImportFileKey,
  collectQueuedFileKeys,
  computeQueueItemAssetSignature,
  normalizePersistedQueueStatus,
  partitionIncomingImportFiles,
  planWorkspaceSyncDiff,
  toSourceFileMeta,
} from './importWorkspace'

describe('importWorkspace', () => {
  describe('buildImportFileKey', () => {
    it('normalizes whitespace and casing while preserving byte size', () => {
      const a = buildImportFileKey({ name: '  Replay_01.PNG ', size: 12345 })
      const b = buildImportFileKey({ name: 'replay_01.png', size: 12345 })
      expect(a).toBe('replay_01.png::12345')
      expect(a).toBe(b)
    })

    it('distinguishes identical filenames with different byte sizes', () => {
      const a = buildImportFileKey({ name: '1.png', size: 1000 })
      const b = buildImportFileKey({ name: '1.png', size: 2048 })
      expect(a).not.toBe(b)
    })
  })

  describe('normalizePersistedQueueStatus', () => {
    it('resets transient slicing and recognizing statuses to pending', () => {
      expect(normalizePersistedQueueStatus('slicing')).toBe('pending')
      expect(normalizePersistedQueueStatus('recognizing')).toBe('pending')
      expect(normalizePersistedQueueStatus('pending')).toBe('pending')
      expect(normalizePersistedQueueStatus('ready')).toBe('ready')
      expect(normalizePersistedQueueStatus('error')).toBe('error')
      expect(normalizePersistedQueueStatus('saved')).toBe('saved')
    })
  })

  describe('partitionIncomingImportFiles', () => {
    const fHistory = { name: 'done.png', size: 100 }
    const fQueued = { name: 'queued.png', size: 200 }
    const fSameNameDiffSize = { name: 'done.png', size: 999 }
    const fFreshA = { name: 'new.png', size: 300 }
    const fFreshDup = { name: ' NEW.PNG ', size: 300 }

    it('skips history, queued, and intra-batch duplicates when enabled', () => {
      const result = partitionIncomingImportFiles(
        [fHistory, fQueued, fSameNameDiffSize, fFreshA, fFreshDup],
        {
          skipImported: true,
          importedKeys: new Set([buildImportFileKey(fHistory)]),
          queuedKeys: new Set([buildImportFileKey(fQueued)]),
        },
      )

      expect(result.accepted).toEqual([fSameNameDiffSize, fFreshA])
      expect(result.skippedHistory).toEqual([fHistory])
      expect(result.skippedQueue).toEqual([fQueued, fFreshDup])
    })

    it('accepts all files when skipImported is false', () => {
      const files = [fHistory, fQueued, fFreshA, fFreshDup]
      const result = partitionIncomingImportFiles(files, {
        skipImported: false,
        importedKeys: new Set([buildImportFileKey(fHistory)]),
        queuedKeys: new Set([buildImportFileKey(fQueued)]),
      })

      expect(result.accepted).toEqual(files)
      expect(result.skippedHistory).toEqual([])
      expect(result.skippedQueue).toEqual([])
    })
  })

  describe('collectQueuedFileKeys', () => {
    it('collects keys from both sourceFiles and live files', () => {
      const keys = collectQueuedFileKeys([
        { sourceFiles: [toSourceFileMeta({ name: 'a.png', size: 10, lastModified: 1 })] },
        { files: [{ name: 'b.png', size: 20 }] },
      ])
      expect(keys.has('a.png::10')).toBe(true)
      expect(keys.has('b.png::20')).toBe(true)
    })
  })

  describe('computeQueueItemAssetSignature & planWorkspaceSyncDiff', () => {
    const fileA = { name: 'a.png', size: 100, lastModified: 10 }
    const sliceA = { filename: 'a-part-1.jpg', sizeBytes: 42 }

    it('prefers slices over raw files when computing signature', () => {
      expect(computeQueueItemAssetSignature({ files: [], slices: [] })).toBe('empty')
      expect(computeQueueItemAssetSignature({ files: [fileA], slices: [] })).toBe(
        'files:a.png:100:10',
      )
      expect(computeQueueItemAssetSignature({ files: [fileA], slices: [sliceA] })).toBe(
        'slices:a-part-1.jpg:42',
      )
    })

    it('avoids rewriting assets on draft-only edits and updates assets only when signature changes', () => {
      type TestItem = {
        id: string
        label: string
        files: Array<typeof fileA>
        slices: Array<typeof sliceA>
      }
      const item1: TestItem = { id: 'q1', label: 'Match 1', files: [fileA], slices: [] }
      const item2: TestItem = { id: 'q2', label: 'Match 2', files: [], slices: [sliceA] }

      const initial = planWorkspaceSyncDiff<TestItem>(new Map(), [item1, item2])
      expect(initial.upsertItems.map((u) => u.item.id)).toEqual(['q1', 'q2'])
      expect(initial.upsertAssetItems.map((u) => u.id)).toEqual(['q1', 'q2'])
      expect(initial.deleteIds).toEqual([])
      expect(initial.deleteAssetIds).toEqual([])

      // Draft-only edit on item1 (same asset signature)
      const item1Edited = { ...item1, label: 'Match 1 Renamed' }
      const afterEdit = planWorkspaceSyncDiff(initial.nextSnapshot, [item1Edited, item2])
      expect(afterEdit.upsertItems.map((u) => u.item.id)).toEqual(['q1'])
      expect(afterEdit.upsertAssetItems).toEqual([])
      expect(afterEdit.deleteAssetIds).toEqual([])

      // Slicing finishes on item1 -> asset signature changes from files: to slices:
      const item1Sliced = { ...item1Edited, slices: [sliceA] }
      const afterSlice = planWorkspaceSyncDiff(afterEdit.nextSnapshot, [item1Sliced, item2])
      expect(afterSlice.upsertItems.map((u) => u.item.id)).toEqual(['q1'])
      expect(afterSlice.upsertAssetItems.map((u) => u.id)).toEqual(['q1'])

      // Removing index 0 -> deleteIds=['q1'], item2 order changes with ZERO asset rewrite
      const afterRemove = planWorkspaceSyncDiff(afterSlice.nextSnapshot, [item2])
      expect(afterRemove.deleteIds).toEqual(['q1'])
      expect(afterRemove.upsertItems).toEqual([{ item: item2, order: 0 }])
      expect(afterRemove.upsertAssetItems).toEqual([])

      // Clearing assets on item2 -> deleteAssetIds=['q2']
      const item2Cleared: TestItem = { ...item2, files: [], slices: [] }
      const afterClearAssets = planWorkspaceSyncDiff(
        afterRemove.nextSnapshot,
        [item2Cleared],
      )
      expect(afterClearAssets.deleteAssetIds).toEqual(['q2'])
      expect(afterClearAssets.upsertAssetItems).toEqual([])
    })
  })

  describe('buildImportedFileRecords', () => {
    it('deduplicates keys and falls back from sourceFiles to files', () => {
      const meta1 = toSourceFileMeta({ name: 'g1.png', size: 512, lastModified: 1 })
      const records = buildImportedFileRecords(
        [
          {
            id: 'q1',
            label: 'Fallback Title',
            draft: { title: 'Game One' },
            sourceFiles: [meta1],
          },
          {
            id: 'q2',
            label: 'Game Two',
            savedMatchId: 'm2',
            files: [
              { name: 'G1.PNG', size: 512, lastModified: 2 },
              { name: 'g2.png', size: 1024, lastModified: 3 },
            ],
          },
        ],
        new Map([['q1', 'm1']]),
        '2026-12-23T02:00:00.000Z',
      )

      expect(records).toEqual([
        {
          key: 'g1.png::512',
          filename: 'G1.PNG',
          fileSize: 512,
          matchId: 'm2',
          matchTitle: 'Game Two',
          importedAt: '2026-12-23T02:00:00.000Z',
        },
        {
          key: 'g2.png::1024',
          filename: 'g2.png',
          fileSize: 1024,
          matchId: 'm2',
          matchTitle: 'Game Two',
          importedAt: '2026-12-23T02:00:00.000Z',
        },
      ])
    })
  })
})
