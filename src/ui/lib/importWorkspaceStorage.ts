import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import {
  normalizePersistedQueueStatus,
  type ImportedFileRecord,
  type ImportedSourceFileMeta,
  type PersistedQueueItemStatus,
  type PersistedSliceMeta,
} from '@/lib/importWorkspace'
import type { ImageSlice } from '@/lib/longImageSlicer'
import type { ImportedReplayDraft } from '@/lib/replayImportParser'
import type { ResolvedImportScript } from '@/lib/replayImportScriptResolver'
import type { ImportQueueViewItem } from '../components/import/ImportQueuePanel'

export interface ImportWorkspaceMeta {
  activeQueueId: string | null
  autoSaveClean: boolean
  skipImportedFiles: boolean
  track: 'external-ai' | 'byok'
  byokGroupMode: 'per-image' | 'combine'
  scriptMode: 'auto-script' | 'fixed-script'
}

interface StoredMetaRecord extends ImportWorkspaceMeta {
  key: 'workspace'
  updatedAt: string
}

interface StoredQueueItemRecord {
  id: string
  order: number
  label: string
  status: PersistedQueueItemStatus
  error?: string
  draft?: ImportedReplayDraft
  resolvedScript?: ResolvedImportScript
  selected: boolean
  dirty?: boolean
  savedMatchId?: string
  sourceFiles?: ImportedSourceFileMeta[]
  sliceMetas?: PersistedSliceMeta[]
  updatedAt: string
}

interface StoredFileMeta {
  name: string
  type: string
  lastModified: number
}

interface StoredQueueAssetRecord {
  itemId: string
  fileBlobs?: Blob[]
  fileMetas?: StoredFileMeta[]
  sliceBlobs?: Blob[]
  updatedAt: string
}

interface ImportWorkspaceDb extends DBSchema {
  meta: {
    key: 'workspace'
    value: StoredMetaRecord
  }
  queueItems: {
    key: string
    value: StoredQueueItemRecord
  }
  queueAssets: {
    key: string
    value: StoredQueueAssetRecord
  }
  importedFiles: {
    key: string
    value: ImportedFileRecord
    indexes: { 'by-importedAt': string }
  }
}

const IMPORT_WORKSPACE_DB_NAME = 'botc-replay-import-workspace'
const IMPORT_WORKSPACE_DB_VERSION = 1

let dbPromise: Promise<IDBPDatabase<ImportWorkspaceDb>> | null = null

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function getImportWorkspaceDb(): Promise<IDBPDatabase<ImportWorkspaceDb>> {
  if (!dbPromise) {
    dbPromise = openDB<ImportWorkspaceDb>(
      IMPORT_WORKSPACE_DB_NAME,
      IMPORT_WORKSPACE_DB_VERSION,
      {
        upgrade(db) {
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' })
          }
          if (!db.objectStoreNames.contains('queueItems')) {
            db.createObjectStore('queueItems', { keyPath: 'id' })
          }
          if (!db.objectStoreNames.contains('queueAssets')) {
            db.createObjectStore('queueAssets', { keyPath: 'itemId' })
          }
          if (!db.objectStoreNames.contains('importedFiles')) {
            const store = db.createObjectStore('importedFiles', { keyPath: 'key' })
            store.createIndex('by-importedAt', 'importedAt')
          }
        },
        blocked() {
          // Another tab is upgrading; leave handled gracefully on next open.
        },
        terminated() {
          dbPromise = null
        },
      },
    ).catch((err) => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = (err as { name?: string }).name
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
}

/** Convert a Blob to a real data: URL so restored slices work in both <img> and vision APIs. */
function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('FileReader returned non-string result'))
      }
    }
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read blob as data URL'))
    }
    reader.readAsDataURL(blob)
  })
}

function toStoredQueueItemRecord(
  item: ImportQueueViewItem,
  order: number,
  updatedAt: string,
): StoredQueueItemRecord {
  const sliceMetas: PersistedSliceMeta[] = item.slices.map((s) => ({
    index: s.index,
    total: s.total,
    width: s.width,
    height: s.height,
    startY: s.startY,
    endY: s.endY,
    filename: s.filename,
    sizeBytes: s.sizeBytes,
  }))
  return {
    id: item.id,
    order,
    label: item.label,
    status: normalizePersistedQueueStatus(item.status),
    ...(item.error ? { error: item.error } : {}),
    ...(item.draft ? { draft: item.draft } : {}),
    ...(item.resolvedScript ? { resolvedScript: item.resolvedScript } : {}),
    selected: item.selected,
    ...(item.dirty ? { dirty: true } : {}),
    ...(item.savedMatchId ? { savedMatchId: item.savedMatchId } : {}),
    ...(item.sourceFiles && item.sourceFiles.length > 0
      ? { sourceFiles: item.sourceFiles }
      : {}),
    ...(sliceMetas.length > 0 ? { sliceMetas } : {}),
    updatedAt,
  }
}

function toStoredQueueAssetRecord(
  item: ImportQueueViewItem,
  updatedAt: string,
): StoredQueueAssetRecord | null {
  // Drop raw source files once compressed slices exist to cut IndexedDB footprint >50%.
  if (item.slices.length > 0) {
    return {
      itemId: item.id,
      sliceBlobs: item.slices.map((s) => s.blob),
      updatedAt,
    }
  }
  if (item.files.length > 0) {
    return {
      itemId: item.id,
      fileBlobs: item.files.map((f) => f),
      fileMetas: item.files.map((f) => ({
        name: f.name,
        type: f.type,
        lastModified: f.lastModified,
      })),
      updatedAt,
    }
  }
  return null
}

export interface LoadedImportWorkspace {
  available: boolean
  meta: ImportWorkspaceMeta | null
  queue: ImportQueueViewItem[]
  importedFiles: ImportedFileRecord[]
}

/**
 * Load persisted workspace preferences, review queue items, binary image assets,
 * and imported-file deduplication history from the isolated IndexedDB store.
 */
export async function loadImportWorkspace(): Promise<LoadedImportWorkspace> {
  if (!isIndexedDbAvailable()) {
    return { available: false, meta: null, queue: [], importedFiles: [] }
  }
  try {
    const db = await getImportWorkspaceDb()
    const [metaRecord, rawItems, rawAssets, historyRecords] = await Promise.all([
      db.get('meta', 'workspace'),
      db.getAll('queueItems'),
      db.getAll('queueAssets'),
      db.getAllFromIndex('importedFiles', 'by-importedAt'),
    ])

    const assetByItemId = new Map<string, StoredQueueAssetRecord>()
    for (const asset of rawAssets) {
      assetByItemId.set(asset.itemId, asset)
    }

    rawItems.sort((a, b) => a.order - b.order)

    const queue: ImportQueueViewItem[] = []
    for (const rec of rawItems) {
      const asset = assetByItemId.get(rec.id)
      const slices: ImageSlice[] = []
      if (
        rec.sliceMetas &&
        rec.sliceMetas.length > 0 &&
        asset?.sliceBlobs &&
        asset.sliceBlobs.length === rec.sliceMetas.length
      ) {
        for (let i = 0; i < rec.sliceMetas.length; i += 1) {
          const meta = rec.sliceMetas[i]!
          const blob = asset.sliceBlobs[i]!
          try {
            const dataUrl = await blobToDataUrl(blob)
            slices.push({
              ...meta,
              blob,
              dataUrl,
            })
          } catch {
            // Skip unreadable slice gracefully so the rest of the draft still restores.
          }
        }
      }

      const files: File[] = []
      if (
        slices.length === 0 &&
        asset?.fileBlobs &&
        asset.fileMetas &&
        asset.fileBlobs.length === asset.fileMetas.length
      ) {
        for (let i = 0; i < asset.fileBlobs.length; i += 1) {
          const blob = asset.fileBlobs[i]!
          const fMeta = asset.fileMetas[i]!
          files.push(
            new File([blob], fMeta.name, {
              type: fMeta.type || blob.type || 'image/jpeg',
              lastModified: fMeta.lastModified,
            }),
          )
        }
      }

      queue.push({
        id: rec.id,
        label: rec.label,
        files,
        slices,
        status: normalizePersistedQueueStatus(rec.status),
        ...(rec.error ? { error: rec.error } : {}),
        ...(rec.draft ? { draft: rec.draft } : {}),
        ...(rec.resolvedScript ? { resolvedScript: rec.resolvedScript } : {}),
        selected: rec.selected,
        ...(rec.dirty ? { dirty: true } : {}),
        ...(rec.savedMatchId ? { savedMatchId: rec.savedMatchId } : {}),
        ...(rec.sourceFiles && rec.sourceFiles.length > 0
          ? { sourceFiles: rec.sourceFiles }
          : {}),
      })
    }

    const meta: ImportWorkspaceMeta | null = metaRecord
      ? {
          activeQueueId: metaRecord.activeQueueId,
          autoSaveClean: metaRecord.autoSaveClean,
          skipImportedFiles: metaRecord.skipImportedFiles,
          track: metaRecord.track,
          byokGroupMode: metaRecord.byokGroupMode,
          scriptMode: metaRecord.scriptMode,
        }
      : null

    return {
      available: true,
      meta,
      queue,
      importedFiles: historyRecords.reverse(),
    }
  } catch {
    return { available: false, meta: null, queue: [], importedFiles: [] }
  }
}

export interface SyncWorkspaceDiffParams {
  meta: ImportWorkspaceMeta
  upsertItems: Array<{ item: ImportQueueViewItem; order: number }>
  deleteIds: string[]
  upsertAssetItems: ImportQueueViewItem[]
  deleteAssetIds: string[]
}

export type SyncWorkspaceDiffResult =
  | { ok: true; quotaTextOnly: false }
  | { ok: true; quotaTextOnly: true }
  | { ok: false; quotaTextOnly: false }

/**
 * Persist lightweight metadata/drafts first, then binary image blobs in a separate
 * transaction so QuotaExceededError degrades cleanly to text-only draft persistence.
 */
export async function syncImportWorkspaceDiff(
  params: SyncWorkspaceDiffParams,
): Promise<SyncWorkspaceDiffResult> {
  if (!isIndexedDbAvailable()) {
    return { ok: false, quotaTextOnly: false }
  }
  const now = new Date().toISOString()

  try {
    const db = await getImportWorkspaceDb()

    // Transaction 1: lightweight metadata & queue items
    const metaTx = db.transaction(['meta', 'queueItems'], 'readwrite')
    const metaStore = metaTx.objectStore('meta')
    const itemStore = metaTx.objectStore('queueItems')

    await metaStore.put({
      key: 'workspace',
      ...params.meta,
      updatedAt: now,
    })

    for (const id of params.deleteIds) {
      await itemStore.delete(id)
    }
    for (const entry of params.upsertItems) {
      await itemStore.put(toStoredQueueItemRecord(entry.item, entry.order, now))
    }
    await metaTx.done

    // Transaction 2: binary assets (only when asset signatures changed)
    const assetDeleteIds = Array.from(
      new Set([...params.deleteIds, ...params.deleteAssetIds]),
    )
    if (assetDeleteIds.length === 0 && params.upsertAssetItems.length === 0) {
      return { ok: true, quotaTextOnly: false }
    }

    try {
      const assetTx = db.transaction('queueAssets', 'readwrite')
      const assetStore = assetTx.objectStore('queueAssets')
      for (const id of assetDeleteIds) {
        await assetStore.delete(id)
      }
      for (const item of params.upsertAssetItems) {
        const record = toStoredQueueAssetRecord(item, now)
        if (record) {
          await assetStore.put(record)
        } else {
          await assetStore.delete(item.id)
        }
      }
      await assetTx.done
      return { ok: true, quotaTextOnly: false }
    } catch (assetErr) {
      if (isQuotaExceededError(assetErr)) {
        return { ok: true, quotaTextOnly: true }
      }
      return { ok: false, quotaTextOnly: false }
    }
  } catch {
    return { ok: false, quotaTextOnly: false }
  }
}

/** Clear only the active review queue cache and assets, preserving `importedFiles`. */
export async function clearImportWorkspaceQueue(
  meta: ImportWorkspaceMeta,
): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false
  const now = new Date().toISOString()
  try {
    const db = await getImportWorkspaceDb()
    const tx = db.transaction(['meta', 'queueItems', 'queueAssets'], 'readwrite')
    await tx.objectStore('queueItems').clear()
    await tx.objectStore('queueAssets').clear()
    await tx.objectStore('meta').put({
      key: 'workspace',
      ...meta,
      activeQueueId: null,
      updatedAt: now,
    })
    await tx.done
    return true
  } catch {
    return false
  }
}

/** Upsert deduplication ledger records into `importedFiles`. */
export async function saveImportedFileRecords(
  records: readonly ImportedFileRecord[],
): Promise<boolean> {
  if (!isIndexedDbAvailable() || records.length === 0) return false
  try {
    const db = await getImportWorkspaceDb()
    const tx = db.transaction('importedFiles', 'readwrite')
    const store = tx.objectStore('importedFiles')
    for (const rec of records) {
      await store.put(rec)
    }
    await tx.done
    return true
  } catch {
    return false
  }
}

/** Remove a single entry from the imported-file deduplication ledger. */
export async function deleteImportedFileRecord(key: string): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false
  try {
    const db = await getImportWorkspaceDb()
    await db.delete('importedFiles', key)
    return true
  } catch {
    return false
  }
}

/** Clear all entries from the imported-file deduplication ledger. */
export async function clearImportedFileRecords(): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false
  try {
    const db = await getImportWorkspaceDb()
    await db.clear('importedFiles')
    return true
  } catch {
    return false
  }
}
