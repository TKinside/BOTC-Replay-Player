import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { SavedCustomScript } from '@/domain'
import type { CustomScriptRepository } from '@/ports'

interface CustomScriptsDb extends DBSchema {
  scripts: {
    key: string
    value: SavedCustomScript
    indexes: { 'by-updatedAt': string }
  }
}

const SCRIPTS_DB_NAME = 'botc-replay-scripts'
const SCRIPTS_DB_VERSION = 1

let cachedScriptsDbPromise: Promise<IDBPDatabase<CustomScriptsDb>> | null = null

function getScriptsDb(): Promise<IDBPDatabase<CustomScriptsDb>> {
  if (!cachedScriptsDbPromise) {
    cachedScriptsDbPromise = openDB<CustomScriptsDb>(
      SCRIPTS_DB_NAME,
      SCRIPTS_DB_VERSION,
      {
        upgrade(db) {
          if (!db.objectStoreNames.contains('scripts')) {
            const store = db.createObjectStore('scripts', { keyPath: 'id' })
            store.createIndex('by-updatedAt', 'updatedAt')
          }
        },
        blocking() {
          const pending = cachedScriptsDbPromise
          cachedScriptsDbPromise = null
          void pending?.then((db) => db.close()).catch(() => {})
        },
        terminated() {
          cachedScriptsDbPromise = null
        },
      },
    )
      .then((db) => {
        db.addEventListener('close', () => {
          cachedScriptsDbPromise = null
        })
        return db
      })
      .catch((err) => {
        cachedScriptsDbPromise = null
        throw err
      })
  }
  return cachedScriptsDbPromise
}

/**
 * Dedicated IndexedDB repository for the personal custom script library.
 * Isolated from `botc-replay-player` to avoid multi-tab upgrade version conflicts.
 */
export class IndexedDbCustomScriptRepository implements CustomScriptRepository {
  async listScripts(): Promise<SavedCustomScript[]> {
    const db = await getScriptsDb()
    const all = await db.getAllFromIndex('scripts', 'by-updatedAt')
    return all.reverse()
  }

  async getScript(id: string): Promise<SavedCustomScript | undefined> {
    const db = await getScriptsDb()
    return db.get('scripts', id)
  }

  async saveScript(script: SavedCustomScript): Promise<void> {
    const db = await getScriptsDb()
    await db.put('scripts', script)
  }

  async deleteScript(id: string): Promise<void> {
    const db = await getScriptsDb()
    await db.delete('scripts', id)
  }
}

export const indexedDbCustomScriptRepository =
  new IndexedDbCustomScriptRepository()
