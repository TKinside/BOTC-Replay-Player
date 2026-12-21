export interface UserSyncMeta {
  initialized: boolean
  cursor: string | null
  lastSyncedAt: string | null
  matchVersions: Record<string, number>
  scriptVersions: Record<string, number>
  preferencesVersion: number | null
  dirtyMatchIds: string[]
  deletedMatchIds: string[]
  dirtyScriptIds: string[]
  deletedScriptIds: string[]
  preferencesDirty: boolean
}

export function createEmptyUserSyncMeta(): UserSyncMeta {
  return {
    initialized: false,
    cursor: null,
    lastSyncedAt: null,
    matchVersions: {},
    scriptVersions: {},
    preferencesVersion: null,
    dirtyMatchIds: [],
    deletedMatchIds: [],
    dirtyScriptIds: [],
    deletedScriptIds: [],
    preferencesDirty: false,
  }
}

export function getSyncMetaStorageKey(userId: string): string {
  return `botc:cloud-sync-meta:v1:${userId}`
}

function uniqueStrings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(new Set(raw.filter((x): x is string => typeof x === 'string' && x.length > 0)))
}

function sanitizeVersionMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 1) {
      out[k] = v
    }
  }
  return out
}

export function loadUserSyncMeta(userId: string): UserSyncMeta {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createEmptyUserSyncMeta()
    }
    const raw = window.localStorage.getItem(getSyncMetaStorageKey(userId))
    if (!raw) return createEmptyUserSyncMeta()
    const obj = JSON.parse(raw) as Partial<UserSyncMeta>
    return {
      initialized: Boolean(obj.initialized),
      cursor: typeof obj.cursor === 'string' ? obj.cursor : null,
      lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : null,
      matchVersions: sanitizeVersionMap(obj.matchVersions),
      scriptVersions: sanitizeVersionMap(obj.scriptVersions),
      preferencesVersion:
        typeof obj.preferencesVersion === 'number' && obj.preferencesVersion >= 1
          ? obj.preferencesVersion
          : null,
      dirtyMatchIds: uniqueStrings(obj.dirtyMatchIds),
      deletedMatchIds: uniqueStrings(obj.deletedMatchIds),
      dirtyScriptIds: uniqueStrings(obj.dirtyScriptIds),
      deletedScriptIds: uniqueStrings(obj.deletedScriptIds),
      preferencesDirty: Boolean(obj.preferencesDirty),
    }
  } catch {
    return createEmptyUserSyncMeta()
  }
}

export function saveUserSyncMeta(userId: string, meta: UserSyncMeta): UserSyncMeta {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(getSyncMetaStorageKey(userId), JSON.stringify(meta))
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
  return meta
}

export function markMatchDirty(meta: UserSyncMeta, id: string): UserSyncMeta {
  return {
    ...meta,
    dirtyMatchIds: Array.from(new Set([...meta.dirtyMatchIds, id])),
    deletedMatchIds: meta.deletedMatchIds.filter((x) => x !== id),
  }
}

export function markMatchDeleted(meta: UserSyncMeta, id: string): UserSyncMeta {
  return {
    ...meta,
    dirtyMatchIds: meta.dirtyMatchIds.filter((x) => x !== id),
    deletedMatchIds: Array.from(new Set([...meta.deletedMatchIds, id])),
  }
}

export function clearMatchQueued(
  meta: UserSyncMeta,
  id: string,
  version?: number,
): UserSyncMeta {
  const matchVersions = { ...meta.matchVersions }
  if (typeof version === 'number' && version >= 1) {
    matchVersions[id] = version
  } else if (version === 0) {
    delete matchVersions[id]
  }
  return {
    ...meta,
    matchVersions,
    dirtyMatchIds: meta.dirtyMatchIds.filter((x) => x !== id),
    deletedMatchIds: meta.deletedMatchIds.filter((x) => x !== id),
  }
}

export function markScriptDirty(meta: UserSyncMeta, id: string): UserSyncMeta {
  return {
    ...meta,
    dirtyScriptIds: Array.from(new Set([...meta.dirtyScriptIds, id])),
    deletedScriptIds: meta.deletedScriptIds.filter((x) => x !== id),
  }
}

export function markScriptDeleted(meta: UserSyncMeta, id: string): UserSyncMeta {
  return {
    ...meta,
    dirtyScriptIds: meta.dirtyScriptIds.filter((x) => x !== id),
    deletedScriptIds: Array.from(new Set([...meta.deletedScriptIds, id])),
  }
}

export function clearScriptQueued(
  meta: UserSyncMeta,
  id: string,
  version?: number,
): UserSyncMeta {
  const scriptVersions = { ...meta.scriptVersions }
  if (typeof version === 'number' && version >= 1) {
    scriptVersions[id] = version
  } else if (version === 0) {
    delete scriptVersions[id]
  }
  return {
    ...meta,
    scriptVersions,
    dirtyScriptIds: meta.dirtyScriptIds.filter((x) => x !== id),
    deletedScriptIds: meta.deletedScriptIds.filter((x) => x !== id),
  }
}

export function markPreferencesDirty(meta: UserSyncMeta): UserSyncMeta {
  return { ...meta, preferencesDirty: true }
}

export function clearPreferencesDirty(
  meta: UserSyncMeta,
  version?: number,
): UserSyncMeta {
  return {
    ...meta,
    preferencesDirty: false,
    preferencesVersion:
      typeof version === 'number' && version >= 1 ? version : meta.preferencesVersion,
  }
}

export function countPendingSyncItems(meta: UserSyncMeta): number {
  return (
    meta.dirtyMatchIds.length +
    meta.deletedMatchIds.length +
    meta.dirtyScriptIds.length +
    meta.deletedScriptIds.length +
    (meta.preferencesDirty ? 1 : 0)
  )
}
