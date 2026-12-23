import type { ImageSlice } from './longImageSlicer'

export type ImportQueueItemStatus =
  | 'pending'
  | 'slicing'
  | 'recognizing'
  | 'ready'
  | 'error'
  | 'saved'

export type PersistedQueueItemStatus = 'pending' | 'ready' | 'error' | 'saved'

export interface ImportedSourceFileMeta {
  key: string
  name: string
  size: number
  lastModified: number
}

export interface ImportedFileRecord {
  key: string
  filename: string
  fileSize: number
  matchId?: string
  matchTitle?: string
  importedAt: string
}

export type PersistedSliceMeta = Omit<ImageSlice, 'dataUrl' | 'blob'>

export interface WorkspaceItemSnapshot<T> {
  item: T
  order: number
  assetSig: string
}

export interface WorkspaceAssetComparableItem {
  id: string
  files: readonly Pick<File, 'name' | 'size' | 'lastModified'>[]
  slices: readonly Pick<ImageSlice, 'filename' | 'sizeBytes'>[]
}

export interface PartitionIncomingFilesOptions {
  skipImported: boolean
  importedKeys: ReadonlySet<string>
  queuedKeys: ReadonlySet<string>
}

export interface PartitionIncomingFilesResult<T> {
  accepted: T[]
  skippedHistory: T[]
  skippedQueue: T[]
}

export interface WorkspaceSyncDiff<T> {
  upsertItems: Array<{ item: T; order: number }>
  deleteIds: string[]
  upsertAssetItems: T[]
  deleteAssetIds: string[]
  nextSnapshot: Map<string, WorkspaceItemSnapshot<T>>
}

export interface ImportedRecordSourceItem {
  id: string
  label: string
  savedMatchId?: string
  draft?: { title?: string }
  sourceFiles?: readonly ImportedSourceFileMeta[]
  files?: readonly Pick<File, 'name' | 'size' | 'lastModified'>[]
}

/** Stable deduplication key combining normalized filename and byte size. */
export function buildImportFileKey(file: { name: string; size: number }): string {
  const normalizedName = file.name.trim().toLowerCase()
  const safeSize = Number.isFinite(file.size) ? Math.max(0, Math.round(file.size)) : 0
  return `${normalizedName}::${safeSize}`
}

/** Snapshot lightweight file identity metadata for persistence and dedupe. */
export function toSourceFileMeta(
  file: Pick<File, 'name' | 'size' | 'lastModified'>,
): ImportedSourceFileMeta {
  return {
    key: buildImportFileKey(file),
    name: file.name,
    size: Number.isFinite(file.size) ? Math.max(0, Math.round(file.size)) : 0,
    lastModified: Number.isFinite(file.lastModified) ? file.lastModified : 0,
  }
}

/** Reset transient in-flight statuses to pending when persisting or restoring. */
export function normalizePersistedQueueStatus(
  status: ImportQueueItemStatus,
): PersistedQueueItemStatus {
  if (status === 'slicing' || status === 'recognizing') {
    return 'pending'
  }
  return status
}

/** Collect all deduplication keys present across current queue items. */
export function collectQueuedFileKeys(
  items: readonly {
    sourceFiles?: readonly ImportedSourceFileMeta[]
    files?: readonly Pick<File, 'name' | 'size'>[]
  }[],
): Set<string> {
  const keys = new Set<string>()
  for (const item of items) {
    if (item.sourceFiles) {
      for (const meta of item.sourceFiles) {
        if (meta.key) keys.add(meta.key)
      }
    }
    if (item.files) {
      for (const file of item.files) {
        keys.add(buildImportFileKey(file))
      }
    }
  }
  return keys
}

/** Partition newly selected files into accepted, skipped-history, and skipped-queue buckets. */
export function partitionIncomingImportFiles<T extends { name: string; size: number }>(
  files: readonly T[],
  options: PartitionIncomingFilesOptions,
): PartitionIncomingFilesResult<T> {
  if (!options.skipImported) {
    return {
      accepted: [...files],
      skippedHistory: [],
      skippedQueue: [],
    }
  }

  const accepted: T[] = []
  const skippedHistory: T[] = []
  const skippedQueue: T[] = []
  const seenInBatch = new Set<string>()

  for (const file of files) {
    const key = buildImportFileKey(file)
    if (options.importedKeys.has(key)) {
      skippedHistory.push(file)
    } else if (options.queuedKeys.has(key) || seenInBatch.has(key)) {
      skippedQueue.push(file)
    } else {
      seenInBatch.add(key)
      accepted.push(file)
    }
  }

  return { accepted, skippedHistory, skippedQueue }
}

/**
 * Compute an asset signature so draft text edits never trigger redundant binary Blob writes.
 * Once slices exist, raw source files are omitted from the asset signature.
 */
export function computeQueueItemAssetSignature(
  item: Pick<WorkspaceAssetComparableItem, 'files' | 'slices'>,
): string {
  if (item.slices.length > 0) {
    return (
      'slices:' +
      item.slices.map((s) => `${s.filename}:${s.sizeBytes}`).join('|')
    )
  }
  if (item.files.length > 0) {
    return (
      'files:' +
      item.files.map((f) => `${f.name}:${f.size}:${f.lastModified}`).join('|')
    )
  }
  return 'empty'
}

/** Compute incremental IndexedDB metadata and binary asset mutations between queue snapshots. */
export function planWorkspaceSyncDiff<T extends WorkspaceAssetComparableItem>(
  prev: ReadonlyMap<string, WorkspaceItemSnapshot<T>>,
  nextItems: readonly T[],
): WorkspaceSyncDiff<T> {
  const upsertItems: Array<{ item: T; order: number }> = []
  const deleteIds: string[] = []
  const upsertAssetItems: T[] = []
  const deleteAssetIds: string[] = []
  const nextSnapshot = new Map<string, WorkspaceItemSnapshot<T>>()

  for (let order = 0; order < nextItems.length; order += 1) {
    const item = nextItems[order]!
    const prevEntry = prev.get(item.id)
    const assetSig = computeQueueItemAssetSignature(item)

    if (!prevEntry || prevEntry.item !== item || prevEntry.order !== order) {
      upsertItems.push({ item, order })
    }

    if (assetSig !== 'empty') {
      if (!prevEntry || prevEntry.assetSig !== assetSig) {
        upsertAssetItems.push(item)
      }
    } else if (prevEntry && prevEntry.assetSig !== 'empty') {
      deleteAssetIds.push(item.id)
    }

    nextSnapshot.set(item.id, { item, order, assetSig })
  }

  for (const prevId of prev.keys()) {
    if (!nextSnapshot.has(prevId)) {
      deleteIds.push(prevId)
    }
  }

  return {
    upsertItems,
    deleteIds,
    upsertAssetItems,
    deleteAssetIds,
    nextSnapshot,
  }
}

/** Build deduplicated ledger records from saved queue items. */
export function buildImportedFileRecords(
  items: readonly ImportedRecordSourceItem[],
  matchIdByItemId?: ReadonlyMap<string, string>,
  nowIso?: string,
): ImportedFileRecord[] {
  const importedAt = nowIso ?? new Date().toISOString()
  const byKey = new Map<string, ImportedFileRecord>()

  for (const item of items) {
    const metas =
      item.sourceFiles && item.sourceFiles.length > 0
        ? item.sourceFiles
        : (item.files ?? []).map(toSourceFileMeta)
    if (metas.length === 0) continue

    const matchId = matchIdByItemId?.get(item.id) ?? item.savedMatchId
    const matchTitle = item.draft?.title?.trim() || item.label

    for (const meta of metas) {
      if (!meta.key) continue
      const record: ImportedFileRecord = {
        key: meta.key,
        filename: meta.name,
        fileSize: meta.size,
        ...(matchId ? { matchId } : {}),
        ...(matchTitle ? { matchTitle } : {}),
        importedAt,
      }
      byKey.set(meta.key, record)
    }
  }

  return Array.from(byKey.values())
}
