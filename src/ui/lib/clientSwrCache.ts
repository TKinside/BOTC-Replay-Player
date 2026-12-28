export const DEFAULT_SWR_TTL_MS = 30_000
const MAX_CACHE_ENTRIES = 200

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

interface InFlightEntry<T> {
  promise: Promise<T>
  generation: number
}

const cacheStore = new Map<string, CacheEntry<unknown>>()
const inFlightStore = new Map<string, InFlightEntry<unknown>>()
let invalidationGen = 0

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError')
  }
  const err = new Error('The operation was aborted.')
  err.name = 'AbortError'
  return err
}

function raceWithSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(createAbortError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError())
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort)
        resolve(val)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

/**
 * In-memory TTL + in-flight deduplication cache for read-heavy client API calls.
 * Caller abort signals reject only that caller's returned promise so shared
 * in-flight requests (e.g. React StrictMode double-mounts) are not cancelled.
 */
export function getOrFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  options?: {
    ttlMs?: number
    force?: boolean
    signal?: AbortSignal
  },
): Promise<T> {
  const signal = options?.signal
  if (signal?.aborted) {
    return Promise.reject(createAbortError())
  }

  const ttlMs = options?.ttlMs ?? DEFAULT_SWR_TTL_MS
  const force = options?.force === true
  const now = Date.now()

  if (!force) {
    const cached = cacheStore.get(key)
    if (cached && cached.expiresAt > now) {
      return Promise.resolve(cached.value as T)
    }
    if (cached) {
      cacheStore.delete(key)
    }

    const existing = inFlightStore.get(key)
    if (existing) {
      return raceWithSignal(existing.promise as Promise<T>, signal)
    }
  }

  const startGen = invalidationGen
  const sharedPromise = fetcher()
    .then((value) => {
      if (invalidationGen === startGen && ttlMs > 0) {
        if (cacheStore.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = cacheStore.keys().next().value
          if (oldestKey !== undefined) {
            cacheStore.delete(oldestKey)
          }
        }
        cacheStore.set(key, {
          value,
          expiresAt: Date.now() + ttlMs,
        })
      }
      return value
    })
    .finally(() => {
      const cur = inFlightStore.get(key)
      if (cur && cur.promise === sharedPromise) {
        inFlightStore.delete(key)
      }
    })

  inFlightStore.set(key, {
    promise: sharedPromise,
    generation: startGen,
  })

  return raceWithSignal(sharedPromise, signal)
}

/** Invalidate all cached and in-flight entries whose key starts with `prefix`. */
export function invalidatePrefix(prefix: string): void {
  invalidationGen += 1
  for (const key of cacheStore.keys()) {
    if (key.startsWith(prefix)) {
      cacheStore.delete(key)
    }
  }
  for (const key of inFlightStore.keys()) {
    if (key.startsWith(prefix)) {
      inFlightStore.delete(key)
    }
  }
}

/** Clear all cached and in-flight entries. */
export function clearSwrCache(): void {
  invalidationGen += 1
  cacheStore.clear()
  inFlightStore.clear()
}
