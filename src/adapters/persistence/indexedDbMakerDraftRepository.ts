import type {
  MakerCustomFontAsset,
  MakerDraft,
  MakerRolePack,
} from '@/lib/maker/types'

const DB_NAME = 'botc-maker-drafts'
const DB_VERSION = 1
const STORE_DRAFTS = 'drafts'
const STORE_PERSONAL_PACKS = 'personal_packs'
const STORE_CUSTOM_FONTS = 'custom_fonts'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORE_PERSONAL_PACKS)) {
        db.createObjectStore(STORE_PERSONAL_PACKS, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(STORE_CUSTOM_FONTS)) {
        db.createObjectStore(STORE_CUSTOM_FONTS, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('无法打开制图草稿数据库'))
  })
}

function getAll<T>(storeName: string): Promise<T[]> {
  return openDb().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly')
        const req = tx.objectStore(storeName).getAll()
        req.onsuccess = () => resolve((req.result as T[]) ?? [])
        req.onerror = () => reject(req.error)
        tx.oncomplete = () => db.close()
      }),
  )
}

function putItem<T>(storeName: string, value: T): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite')
        tx.objectStore(storeName).put(value)
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error)
        }
      }),
  )
}

function deleteItem(storeName: string, key: string): Promise<void> {
  return openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite')
        tx.objectStore(storeName).delete(key)
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onerror = () => {
          db.close()
          reject(tx.error)
        }
      }),
  )
}

export const makerDraftRepository = {
  async listDrafts(): Promise<MakerDraft[]> {
    const items = await getAll<MakerDraft>(STORE_DRAFTS)
    return items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
  },
  saveDraft(draft: MakerDraft): Promise<void> {
    return putItem(STORE_DRAFTS, draft)
  },
  deleteDraft(id: string): Promise<void> {
    return deleteItem(STORE_DRAFTS, id)
  },
  listPersonalPacks(): Promise<MakerRolePack[]> {
    return getAll<MakerRolePack>(STORE_PERSONAL_PACKS)
  },
  savePersonalPack(pack: MakerRolePack): Promise<void> {
    return putItem(STORE_PERSONAL_PACKS, pack)
  },
  deletePersonalPack(id: string): Promise<void> {
    return deleteItem(STORE_PERSONAL_PACKS, id)
  },
  listCustomFonts(): Promise<MakerCustomFontAsset[]> {
    return getAll<MakerCustomFontAsset>(STORE_CUSTOM_FONTS)
  },
  saveCustomFont(font: MakerCustomFontAsset): Promise<void> {
    return putItem(STORE_CUSTOM_FONTS, font)
  },
  deleteCustomFont(id: string): Promise<void> {
    return deleteItem(STORE_CUSTOM_FONTS, id)
  },
}
