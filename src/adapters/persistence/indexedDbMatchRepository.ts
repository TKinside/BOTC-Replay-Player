import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Match } from '@/domain'
import { buildMatchSummary, type MatchSummary } from '@/lib/matchSummary'
import type { MatchRepository } from '@/ports'

interface BotcDb extends DBSchema {
  matches: {
    key: string
    value: Match
    indexes: { 'by-updatedAt': string }
  }
  match_summaries: {
    key: string
    value: MatchSummary
    indexes: { 'by-updatedAt': string }
  }
}

const DB_NAME = 'botc-replay-player'
const DB_VERSION = 2

let cachedDbPromise: Promise<IDBPDatabase<BotcDb>> | null = null

function getDb(): Promise<IDBPDatabase<BotcDb>> {
  if (!cachedDbPromise) {
    cachedDbPromise = openDB<BotcDb>(DB_NAME, DB_VERSION, {
      upgrade(db, oldVersion, _newVersion, transaction) {
        if (!db.objectStoreNames.contains('matches')) {
          const store = db.createObjectStore('matches', { keyPath: 'id' })
          store.createIndex('by-updatedAt', 'updatedAt')
        }
        if (!db.objectStoreNames.contains('match_summaries')) {
          const summaryStore = db.createObjectStore('match_summaries', {
            keyPath: 'id',
          })
          summaryStore.createIndex('by-updatedAt', 'updatedAt')
        }
        if (oldVersion > 0 && oldVersion < 2) {
          const matchStore = transaction.objectStore('matches')
          const summaryStore = transaction.objectStore('match_summaries')
          void matchStore.getAll().then((existingMatches) => {
            for (const match of existingMatches) {
              try {
                void summaryStore.put(buildMatchSummary(match))
              } catch {
                // Skip malformed legacy records; self-heal handles valid ones.
              }
            }
          })
        }
      },
      blocking() {
        const pending = cachedDbPromise
        cachedDbPromise = null
        void pending?.then((db) => db.close()).catch(() => {})
      },
      terminated() {
        cachedDbPromise = null
      },
    })
      .then((db) => {
        db.addEventListener('close', () => {
          cachedDbPromise = null
        })
        return db
      })
      .catch((err) => {
        cachedDbPromise = null
        throw err
      })
  }
  return cachedDbPromise
}

/**
 * IndexedDB MatchRepository v2:
 * - Stores full `Match` records in `matches`
 * - Stores lightweight `MatchSummary` projections in `match_summaries`
 * - Performs atomic dual-write/delete across both stores in one transaction
 */
export class IndexedDbMatchRepository implements MatchRepository {
  async listMatches(): Promise<Match[]> {
    const db = await getDb()
    const all = await db.getAllFromIndex('matches', 'by-updatedAt')
    return all.reverse()
  }

  async listMatchSummaries(): Promise<MatchSummary[]> {
    const db = await getDb()
    const summaries = await db.getAllFromIndex('match_summaries', 'by-updatedAt')
    if (summaries.length > 0) {
      return summaries.reverse()
    }
    const matchCount = await db.count('matches')
    if (matchCount === 0) {
      return []
    }
    const matches = await db.getAllFromIndex('matches', 'by-updatedAt')
    const backfilled = matches.map(buildMatchSummary)
    const tx = db.transaction('match_summaries', 'readwrite')
    await Promise.all([
      ...backfilled.map((item) => tx.store.put(item)),
      tx.done,
    ])
    return backfilled.reverse()
  }

  async getMatch(id: string): Promise<Match | undefined> {
    const db = await getDb()
    return db.get('matches', id)
  }

  async saveMatch(match: Match): Promise<void> {
    const db = await getDb()
    const summary = buildMatchSummary(match)
    const tx = db.transaction(['matches', 'match_summaries'], 'readwrite')
    await Promise.all([
      tx.objectStore('matches').put(match),
      tx.objectStore('match_summaries').put(summary),
      tx.done,
    ])
  }

  async deleteMatch(id: string): Promise<void> {
    const db = await getDb()
    const tx = db.transaction(['matches', 'match_summaries'], 'readwrite')
    await Promise.all([
      tx.objectStore('matches').delete(id),
      tx.objectStore('match_summaries').delete(id),
      tx.done,
    ])
  }
}

export const indexedDbMatchRepository = new IndexedDbMatchRepository()
