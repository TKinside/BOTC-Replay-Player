import type {
  RoleDef,
  SavedCustomScript,
  ScriptSnapshot,
} from '@/domain'

export const MAX_SCRIPT_VERSION_LENGTH = 24

export type ScriptRoleDiffField = 'name' | 'faction' | 'ability' | 'nightOrder'

export interface ScriptRoleModification {
  before: RoleDef
  after: RoleDef
  changedFields: ScriptRoleDiffField[]
}

export interface ScriptVersionDiff {
  added: RoleDef[]
  removed: RoleDef[]
  modified: ScriptRoleModification[]
  unchangedCount: number
  hasChanges: boolean
}

export interface SavedCustomScriptGroup {
  nameKey: string
  name: string
  primary: SavedCustomScript
  versions: SavedCustomScript[]
  versionCount: number
}

function cleanRoleKey(id: string): string {
  return id.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase()
}

const OUTER_BRACKETS_RE = /^[《》【】[\]「」"'“”‘’]+|[《》【】[\]「」"'“”‘’]+$/g
const TRAILING_AUTHOR_RE = /\s+(?:by|作者[:：]?)\s+.+$/iu
const TRAILING_PAREN_AUTHOR_RE = /\s*[（(]\s*(?:by|作者[:：]?)\s*[^)）]+[)）]\s*$/iu
const TRAILING_VERSION_RE = /\s*[-·•]?\s*v\d+(?:\.\d+)*\s*$/iu

/**
 * Looser script name key stripping outer brackets, trailing `by 作者` / `(作者：...)`,
 * trailing `vX.Y` version suffixes, whitespace, and punctuation.
 */
export function normalizeLooseScriptNameKey(name: string): string {
  let clean = name.trim()
  for (let i = 0; i < 3; i += 1) {
    const prev = clean
    clean = clean
      .replace(OUTER_BRACKETS_RE, '')
      .replace(TRAILING_PAREN_AUTHOR_RE, '')
      .replace(TRAILING_AUTHOR_RE, '')
      .replace(TRAILING_VERSION_RE, '')
      .trim()
    if (clean === prev) break
  }
  return clean.replace(/[\s·・•_\-—–]/g, '').toLowerCase()
}

/** Compute role-ID set overlap and Jaccard similarity between two role lists. */
export function computeScriptRoleOverlap(
  aRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
  bRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
): { overlap: number; union: number; jaccard: number } {
  const setA = new Set(
    aRoles.map((r) => cleanRoleKey(r.id) || normalizeNameKey(r.name)).filter(Boolean),
  )
  const setB = new Set(
    bRoles.map((r) => cleanRoleKey(r.id) || normalizeNameKey(r.name)).filter(Boolean),
  )
  if (setA.size === 0 || setB.size === 0) {
    return { overlap: 0, union: Math.max(setA.size, setB.size), jaccard: 0 }
  }
  let overlap = 0
  for (const key of setA) {
    if (setB.has(key)) overlap += 1
  }
  const union = setA.size + setB.size - overlap
  return {
    overlap,
    union,
    jaccard: union > 0 ? overlap / union : 0,
  }
}

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function sortTimestampMs(script: Pick<SavedCustomScript, 'lastUsedAt' | 'updatedAt' | 'createdAt'>): number {
  return Date.parse(script.lastUsedAt || script.updatedAt || script.createdAt) || 0
}

function compareSavedScriptsByRecency(a: SavedCustomScript, b: SavedCustomScript): number {
  const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
  if (pinDiff !== 0) return pinDiff
  const timeDiff = sortTimestampMs(b) - sortTimestampMs(a)
  if (timeDiff !== 0) return timeDiff
  return a.id.localeCompare(b.id)
}

/** Normalize an optional script version tag (trimmed, single-line, capped at 24 chars). */
export function normalizeScriptVersion(raw: unknown): string | undefined {
  let text = ''
  if (typeof raw === 'string') {
    text = raw
  } else if (typeof raw === 'number' && Number.isFinite(raw)) {
    text = String(raw)
  } else {
    return undefined
  }
  const clean = text.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!clean) return undefined
  return clean.slice(0, MAX_SCRIPT_VERSION_LENGTH)
}

/** Resolve version label from `script.version` or `_meta.version`. */
export function resolveScriptVersion(
  script: Pick<ScriptSnapshot, 'version' | 'meta'>,
): string | undefined {
  return (
    normalizeScriptVersion(script.version) ??
    normalizeScriptVersion(script.meta?.version)
  )
}

/** Format `name` with optional version badge suffix (`name · version`). */
export function formatScriptNameWithVersion(
  name: string,
  version?: string,
): string {
  const cleanVer = normalizeScriptVersion(version)
  return cleanVer ? `${name} · ${cleanVer}` : name
}

/**
 * Compute a deterministic 16-hex-char fingerprint over normalized role mechanics
 * (role ID, display name, faction, ability text, firstNight, otherNight).
 */
export function computeScriptContentFingerprint(
  snapshot: Pick<ScriptSnapshot, 'roles'>,
): string {
  const rows = snapshot.roles
    .map((role) => {
      const id = cleanRoleKey(role.id) || normalizeNameKey(role.name)
      const name = role.name.trim()
      const ability = (role.ability ?? '').trim()
      const firstNight = role.firstNight ?? 0
      const otherNight = role.otherNight ?? 0
      return [id, name, role.faction, ability, firstNight, otherNight] as const
    })
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))

  const canonical = JSON.stringify(rows)
  const hi = fnv1a32(canonical, 0x811c9dc5).toString(16).padStart(8, '0')
  const lo = fnv1a32(`v2:${canonical}`, 0x9e3779b1).toString(16).padStart(8, '0')
  return `${hi}${lo}`
}

/** Read cached `contentHash` or compute it on the fly for legacy saved scripts. */
export function getSavedScriptContentHash(
  script: Pick<SavedCustomScript, 'contentHash' | 'snapshot'>,
): string {
  if (typeof script.contentHash === 'string' && script.contentHash.trim()) {
    return script.contentHash.trim()
  }
  return computeScriptContentFingerprint(script.snapshot)
}

function diffRoleFields(before: RoleDef, after: RoleDef): ScriptRoleDiffField[] {
  const fields: ScriptRoleDiffField[] = []
  if (before.name.trim() !== after.name.trim()) fields.push('name')
  if (before.faction !== after.faction) fields.push('faction')
  if ((before.ability ?? '').trim() !== (after.ability ?? '').trim()) {
    fields.push('ability')
  }
  if (
    (before.firstNight ?? 0) !== (after.firstNight ?? 0) ||
    (before.otherNight ?? 0) !== (after.otherNight ?? 0)
  ) {
    fields.push('nightOrder')
  }
  return fields
}

/** Compare two script role snapshots and classify added, removed, and field-modified roles. */
export function compareScriptSnapshots(
  base: Pick<ScriptSnapshot, 'roles'>,
  target: Pick<ScriptSnapshot, 'roles'>,
): ScriptVersionDiff {
  const baseById = new Map<string, RoleDef>()
  for (const r of base.roles) {
    const key = cleanRoleKey(r.id) || normalizeNameKey(r.name)
    if (key && !baseById.has(key)) baseById.set(key, r)
  }

  const targetById = new Map<string, RoleDef>()
  for (const r of target.roles) {
    const key = cleanRoleKey(r.id) || normalizeNameKey(r.name)
    if (key && !targetById.has(key)) targetById.set(key, r)
  }

  const added: RoleDef[] = []
  const removed: RoleDef[] = []
  const modified: ScriptRoleModification[] = []
  let unchangedCount = 0

  for (const [key, after] of targetById.entries()) {
    const before = baseById.get(key)
    if (!before) {
      added.push(after)
      continue
    }
    const changedFields = diffRoleFields(before, after)
    if (changedFields.length > 0) {
      modified.push({ before, after, changedFields })
    } else {
      unchangedCount += 1
    }
  }

  for (const [key, before] of baseById.entries()) {
    if (!targetById.has(key)) {
      removed.push(before)
    }
  }

  return {
    added,
    removed,
    modified,
    unchangedCount,
    hasChanges: added.length > 0 || removed.length > 0 || modified.length > 0,
  }
}

/**
 * Suggest a unique version label for a new version under the same script name:
 * prefers non-conflicting incoming `_meta.version`, disambiguates duplicates with `(#2)`,
 * and auto-increments `v2`, `v3`, ... when no explicit version was supplied.
 */
export function suggestNextVersionLabel(
  existingSiblings: readonly SavedCustomScript[],
  incomingVersion?: string,
): string {
  const usedLower = new Set<string>()
  let maxNumeric = existingSiblings.length > 0 ? 1 : 0

  for (const s of existingSiblings) {
    const ver = normalizeScriptVersion(s.version ?? s.snapshot.version)
    if (!ver) continue
    usedLower.add(ver.toLowerCase())
    const m = /^v(\d+)$/i.exec(ver)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n > maxNumeric) maxNumeric = n
    }
  }

  const cleanIncoming = normalizeScriptVersion(incomingVersion)
  if (cleanIncoming) {
    if (!usedLower.has(cleanIncoming.toLowerCase())) {
      return cleanIncoming
    }
    let suffix = 2
    while (suffix < 100) {
      const tag = ` (#${suffix})`
      const candidate =
        cleanIncoming.slice(0, MAX_SCRIPT_VERSION_LENGTH - tag.length) + tag
      if (!usedLower.has(candidate.toLowerCase())) return candidate
      suffix += 1
    }
  }

  let nextNum = Math.max(2, maxNumeric + 1)
  while (usedLower.has(`v${nextNum}`)) {
    nextNum += 1
  }
  return `v${nextNum}`
}

/**
 * Group saved custom scripts by normalized script name while electing each group's primary
 * version (pinned > most recently used/updated) and preserving version order within each group.
 */
export function groupSavedCustomScripts(
  scripts: readonly SavedCustomScript[],
): SavedCustomScriptGroup[] {
  const byKey = new Map<string, SavedCustomScript[]>()
  for (const s of scripts) {
    const key = normalizeNameKey(s.name) || s.id
    const list = byKey.get(key)
    if (list) list.push(s)
    else byKey.set(key, [s])
  }

  const groups: SavedCustomScriptGroup[] = []
  for (const [nameKey, items] of byKey.entries()) {
    const sorted = items.slice().sort(compareSavedScriptsByRecency)
    const primary = sorted[0]!
    groups.push({
      nameKey,
      name: primary.name,
      primary,
      versions: sorted,
      versionCount: sorted.length,
    })
  }

  return groups.sort((a, b) => {
    const pinDiff = Number(Boolean(b.primary.pinned)) - Number(Boolean(a.primary.pinned))
    if (pinDiff !== 0) return pinDiff
    const timeDiff = sortTimestampMs(b.primary) - sortTimestampMs(a.primary)
    if (timeDiff !== 0) return timeDiff
    return a.name.localeCompare(b.name, 'zh-CN')
  })
}

/** Attach explicit `version` and `meta.savedScriptId` to a `ScriptSnapshot` before starting/switching a match. */
export function attachSavedScriptLink(
  snapshot: ScriptSnapshot,
  saved: Pick<SavedCustomScript, 'id' | 'version'>,
): ScriptSnapshot {
  const version =
    normalizeScriptVersion(saved.version) ?? resolveScriptVersion(snapshot)
  return {
    ...snapshot,
    ...(version ? { version } : {}),
    meta: {
      ...(snapshot.meta ?? {}),
      savedScriptId: saved.id,
    },
  }
}

function pickBestSiblingMatch(
  script: Pick<ScriptSnapshot, 'name' | 'roles' | 'version' | 'meta'>,
  siblings: readonly SavedCustomScript[],
): SavedCustomScript | undefined {
  if (siblings.length === 0) return undefined
  if (siblings.length === 1) return siblings[0]

  const ordered = siblings.slice().sort(compareSavedScriptsByRecency)
  if (script.roles.length > 0) {
    const incomingHash = computeScriptContentFingerprint(script)
    const hashHit = ordered.find(
      (s) => getSavedScriptContentHash(s) === incomingHash,
    )
    if (hashHit) return hashHit
  }

  const ver = resolveScriptVersion(script)?.toLowerCase()
  if (ver) {
    const verHit = ordered.find(
      (s) =>
        normalizeScriptVersion(s.version ?? s.snapshot.version)?.toLowerCase() ===
        ver,
    )
    if (verHit) return verHit
  }

  if (script.roles.length > 0) {
    let best: SavedCustomScript | undefined
    let bestScore = -1
    for (const candidate of ordered) {
      const { jaccard } = computeScriptRoleOverlap(
        script.roles,
        candidate.snapshot.roles,
      )
      if (jaccard > bestScore) {
        bestScore = jaccard
        best = candidate
      }
    }
    if (best && bestScore > 0) return best
  }

  return ordered[0]
}

/**
 * Find the best matching `SavedCustomScript` for a match/imported script snapshot:
 * 1. exact `meta.savedScriptId`
 * 2. exact normalized name siblings (`contentHash` -> `version` -> overlap -> primary)
 * 3. loose normalized name siblings (strips `by 作者`, brackets, trailing version)
 * 4. cross-name exact `contentHash` (`>= 4` roles)
 * 5. cross-name high role-ID overlap (`>= 6` roles, Jaccard `>= 0.85`)
 */
export function findBestMatchingSavedScript(
  script: Pick<ScriptSnapshot, 'name' | 'roles' | 'version' | 'meta'>,
  savedScripts: readonly SavedCustomScript[],
): SavedCustomScript | undefined {
  const savedId =
    typeof script.meta?.savedScriptId === 'string'
      ? script.meta.savedScriptId
      : undefined
  if (savedId) {
    const byId = savedScripts.find((s) => s.id === savedId)
    if (byId) return byId
  }

  const nameKey = normalizeNameKey(script.name)
  if (nameKey) {
    const exactSiblings = savedScripts.filter(
      (s) => normalizeNameKey(s.name) === nameKey,
    )
    const exactHit = pickBestSiblingMatch(script, exactSiblings)
    if (exactHit) return exactHit
  }

  const looseKey = normalizeLooseScriptNameKey(script.name)
  if (looseKey) {
    const looseSiblings = savedScripts.filter(
      (s) => normalizeLooseScriptNameKey(s.name) === looseKey,
    )
    const looseHit = pickBestSiblingMatch(script, looseSiblings)
    if (looseHit) return looseHit
  }

  if (script.roles.length >= 4) {
    const orderedAll = savedScripts.slice().sort(compareSavedScriptsByRecency)
    const incomingHash = computeScriptContentFingerprint(script)
    const crossHashHit = orderedAll.find(
      (s) => getSavedScriptContentHash(s) === incomingHash,
    )
    if (crossHashHit) return crossHashHit
  }

  if (script.roles.length >= 6) {
    const orderedAll = savedScripts.slice().sort(compareSavedScriptsByRecency)
    let best: SavedCustomScript | undefined
    let bestScore = -1
    for (const candidate of orderedAll) {
      const { overlap, jaccard } = computeScriptRoleOverlap(
        script.roles,
        candidate.snapshot.roles,
      )
      if (overlap >= 6 && jaccard >= 0.85 && jaccard > bestScore) {
        bestScore = jaccard
        best = candidate
      }
    }
    if (best) return best
  }

  return undefined
}
