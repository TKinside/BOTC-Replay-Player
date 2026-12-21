export const PLAYER_ALIAS_STORAGE_KEY = 'botc:player-aliases:v1'
export const PLAYER_ALIAS_CHANGE_EVENT = 'botc:player-aliases-changed'

/** Normalize a player nickname to a case-insensitive trimmed lookup key. */
export function normalizePlayerNameKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Sanitize and flatten a raw alias map (`sourceNickname -> targetCanonicalName`).
 * Strips empty entries, self-mappings, and cycles while flattening transitive chains.
 */
export function sanitizeAliasMap(
  raw: Readonly<Record<string, string>>,
): Record<string, string> {
  const stepMap = new Map<string, string>()

  for (const [rawKey, rawTarget] of Object.entries(raw)) {
    const key = normalizePlayerNameKey(rawKey)
    const target = rawTarget.trim()
    if (!key || !target) continue
    if (normalizePlayerNameKey(target) === key) continue
    stepMap.set(key, target)
  }

  const cleaned: Record<string, string> = {}
  for (const key of stepMap.keys()) {
    const visited = new Set<string>([key])
    let currentTarget = stepMap.get(key)!
    let cycled = false

    while (true) {
      const nextKey = normalizePlayerNameKey(currentTarget)
      const hop = stepMap.get(nextKey)
      if (!hop) break
      if (visited.has(nextKey)) {
        cycled = true
        break
      }
      visited.add(nextKey)
      currentTarget = hop
    }

    if (!cycled && normalizePlayerNameKey(currentTarget) !== key) {
      cleaned[key] = currentTarget
    }
  }

  return cleaned
}

/** Resolve a raw player nickname into its canonical aggregation key and display label. */
export function resolveCanonicalPlayerName(
  rawName: string,
  aliasMap: Readonly<Record<string, string>>,
): { key: string; displayName: string } {
  const trimmed = rawName.trim() || '未命名玩家'
  const baseKey = normalizePlayerNameKey(trimmed)
  const visited = new Set<string>([baseKey])
  let displayName = trimmed
  let key = baseKey

  while (true) {
    const mapped = aliasMap[key]?.trim()
    if (!mapped) break
    const mappedKey = normalizePlayerNameKey(mapped)
    if (!mappedKey || visited.has(mappedKey)) break
    visited.add(mappedKey)
    displayName = mapped
    key = mappedKey
  }

  return { key, displayName }
}

/** Safely read persisted player alias rules from `localStorage`. */
export function loadPlayerAliases(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {}
    const raw = localStorage.getItem(PLAYER_ALIAS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const entries: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') entries[k] = v
    }
    return sanitizeAliasMap(entries)
  } catch {
    return {}
  }
}

/** Persist sanitized player alias rules into `localStorage`. */
export function savePlayerAliases(map: Readonly<Record<string, string>>): void {
  try {
    if (typeof localStorage === 'undefined') return
    const cleaned = sanitizeAliasMap(map)
    if (Object.keys(cleaned).length === 0) {
      localStorage.removeItem(PLAYER_ALIAS_STORAGE_KEY)
    } else {
      localStorage.setItem(PLAYER_ALIAS_STORAGE_KEY, JSON.stringify(cleaned))
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PLAYER_ALIAS_CHANGE_EVENT))
    }
  } catch {
    // Ignore quota/storage errors in private browsing environments.
  }
}
