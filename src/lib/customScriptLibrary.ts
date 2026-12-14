import type {
  RoleDef,
  SavedCustomScript,
  ScriptCustomRoleActionsMap,
  ScriptSnapshot,
} from '@/domain'
import {
  META_QUICK_ACTIONS_KEY,
  mergeScriptCustomRoleActionsMap,
  sanitizeScriptCustomRoleActionsMap,
} from './customRoleQuickActions'

export interface ScriptFactionCounts {
  townsfolk: number
  outsider: number
  minion: number
  demon: number
  traveler: number
  other: number
}

export interface CustomScriptImportPlan {
  toSave: SavedCustomScript[]
  addedCount: number
  overwrittenCount: number
  skippedCount: number
}

/** Normalize a script name for case-insensitive duplicate / same-name matching. */
export function normalizeScriptNameKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Sort saved custom scripts with pinned items first, then most recently used or updated,
 * falling back to locale name order.
 */
export function sortSavedCustomScripts(
  scripts: readonly SavedCustomScript[],
): SavedCustomScript[] {
  return scripts.slice().sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    if (pinDiff !== 0) return pinDiff
    const timeA = Date.parse(a.lastUsedAt || a.updatedAt || a.createdAt) || 0
    const timeB = Date.parse(b.lastUsedAt || b.updatedAt || b.createdAt) || 0
    if (timeA !== timeB) return timeB - timeA
    return a.name.localeCompare(b.name, 'zh-CN')
  })
}

/** Strip HTML breaks/tags from script meta description into a concise single-line summary. */
export function extractScriptSummary(
  snapshot: Pick<ScriptSnapshot, 'meta'>,
  maxLength = 88,
): string {
  const rawDesc = snapshot.meta?.description
  if (typeof rawDesc !== 'string' || !rawDesc.trim()) return ''
  const plain = rawDesc
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return ''
  if (plain.length <= maxLength) return plain
  return `${plain.slice(0, Math.max(1, maxLength - 1)).trimEnd()}…`
}

/** Count script roles across standard Blood on the Clocktower factions. */
export function countScriptFactions(
  roles: readonly RoleDef[],
): ScriptFactionCounts {
  const counts: ScriptFactionCounts = {
    townsfolk: 0,
    outsider: 0,
    minion: 0,
    demon: 0,
    traveler: 0,
    other: 0,
  }
  for (const role of roles) {
    if (role.faction === 'townsfolk') counts.townsfolk += 1
    else if (role.faction === 'outsider') counts.outsider += 1
    else if (role.faction === 'minion') counts.minion += 1
    else if (role.faction === 'demon') counts.demon += 1
    else if (role.faction === 'traveler') counts.traveler += 1
    else counts.other += 1
  }
  return counts
}

/** Export a single saved script snapshot (or lossless raw JSON) as Townsquare Script JSON text. */
export function exportScriptSnapshotToTownsquareJson(
  snapshot: ScriptSnapshot,
  rawJson?: string,
  customRoleActions?: ScriptCustomRoleActionsMap,
): string {
  const cleanActions = sanitizeScriptCustomRoleActionsMap(customRoleActions)

  if (typeof rawJson === 'string' && rawJson.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawJson)
      if (Array.isArray(parsed)) {
        let hasMeta = false
        const updated = parsed.map((entry) => {
          if (
            entry &&
            typeof entry === 'object' &&
            (entry as Record<string, unknown>).id === '_meta'
          ) {
            hasMeta = true
            const nextMeta: Record<string, unknown> = {
              ...(entry as Record<string, unknown>),
              name: snapshot.name,
            }
            if (cleanActions) {
              nextMeta[META_QUICK_ACTIONS_KEY] = cleanActions
            } else {
              delete nextMeta[META_QUICK_ACTIONS_KEY]
            }
            return nextMeta
          }
          return entry
        })
        if (!hasMeta && cleanActions) {
          updated.unshift({
            id: '_meta',
            name: snapshot.name,
            [META_QUICK_ACTIONS_KEY]: cleanActions,
          })
        }
        return JSON.stringify(updated, null, 2)
      }
    } catch {
      // Fall through to synthesized Townsquare array.
    }
  }

  const metaEntry: Record<string, unknown> = {
    ...(snapshot.meta ?? {}),
    id: '_meta',
    name: snapshot.name,
  }
  if (snapshot.author) metaEntry.author = snapshot.author
  if (snapshot.logoUrl && !metaEntry.logo) metaEntry.logo = snapshot.logoUrl
  if (cleanActions) {
    metaEntry[META_QUICK_ACTIONS_KEY] = cleanActions
  } else {
    delete metaEntry[META_QUICK_ACTIONS_KEY]
  }

  const roleEntries = snapshot.roles.map((role) => {
    if (role.raw && typeof role.raw === 'object') {
      return { ...role.raw, name: role.name }
    }
    const obj: Record<string, unknown> = {
      id: role.id,
      name: role.name,
      team: role.faction,
    }
    if (role.ability) obj.ability = role.ability
    if (role.imageUrl) obj.image = role.imageUrl
    if (role.firstNight !== undefined) obj.firstNight = role.firstNight
    if (role.otherNight !== undefined) obj.otherNight = role.otherNight
    if (role.reminders && role.reminders.length > 0) {
      obj.reminders = role.reminders
    }
    return obj
  })

  return JSON.stringify([metaEntry, ...roleEntries], null, 2)
}

/**
 * Plan which incoming saved scripts to persist or skip during backup import.
 * Matches existing scripts by normalized name or id, preserving existing id & pin status on overwrite.
 */
export function planCustomScriptImport(
  existing: readonly SavedCustomScript[],
  incoming: readonly SavedCustomScript[],
  mode: 'skip' | 'overwrite',
): CustomScriptImportPlan {
  const byId = new Map(existing.map((s) => [s.id, s]))
  const byName = new Map(
    existing.map((s) => [normalizeScriptNameKey(s.name), s]),
  )

  const toSave: SavedCustomScript[] = []
  let addedCount = 0
  let overwrittenCount = 0
  let skippedCount = 0

  for (const item of incoming) {
    const key = normalizeScriptNameKey(item.name)
    const match = byId.get(item.id) ?? (key ? byName.get(key) : undefined)
    if (!match) {
      addedCount += 1
      toSave.push(item)
      byId.set(item.id, item)
      if (key) byName.set(key, item)
    } else if (mode === 'overwrite') {
      overwrittenCount += 1
      const mergedActions = mergeScriptCustomRoleActionsMap(
        match.customRoleActions,
        item.customRoleActions,
      )
      const merged: SavedCustomScript = {
        ...item,
        id: match.id,
        pinned: Boolean(match.pinned || item.pinned),
        createdAt: match.createdAt || item.createdAt,
        ...(mergedActions ? { customRoleActions: mergedActions } : {}),
      }
      toSave.push(merged)
      byId.set(merged.id, merged)
      if (key) byName.set(key, merged)
    } else {
      skippedCount += 1
    }
  }

  return { toSave, addedCount, overwrittenCount, skippedCount }
}
