import type {
  FactionId,
  RoleDef,
  SavedCustomScript,
  ScriptSnapshot,
} from '@/domain'
import type { AppLocale } from '@/i18n'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { resolveCatalogRoleFallback } from '@/adapters/script/townsquareJson'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'
import { lookupWikiRole } from '@/lib/wikiRoleIndex'
import {
  buildScriptRoleMatcher,
  type ImportedReplayDraft,
  type RawImportedReplay,
} from './replayImportParser'

export type ResolvedImportScriptSource =
  | 'official-match'
  | 'library-match'
  | 'auto-assembled'
  | 'manual'

export interface ResolvedImportScript {
  snapshot: ScriptSnapshot
  savedScript?: SavedCustomScript
  source: ResolvedImportScriptSource
  detectedScriptName?: string
  officialRoleCount: number
  customRoleCount: number
  matchScore?: number
}

export interface MentionedRoleHint {
  name: string
  factionHint?: FactionId
}

export interface ScriptMismatchSummary {
  totalSeatsWithRole: number
  unmatchedCount: number
  ratio: number
}

const FACTION_SORT_ORDER: Record<FactionId, number> = {
  townsfolk: 0,
  outsider: 1,
  minion: 2,
  demon: 3,
  traveler: 4,
  fabled: 5,
  loric: 6,
  unknown: 7,
}

function normalizeScriptNameKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s·・•_\-—–"'“”‘’()（）[\]【】{}《》]/g, '')
}

function normalizeRoleLookupKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s·・•_\-—–"'“”‘’()（）[\]【】{}]/g, '')
    .replace(/^@+/, '')
}

function hashFnv1a8(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function parseFactionHint(raw: string | undefined): FactionId | undefined {
  const norm = (raw ?? '').trim().toLowerCase()
  if (!norm) return undefined
  if (norm === 'townsfolk' || norm.includes('镇民')) return 'townsfolk'
  if (norm === 'outsider' || norm.includes('外来')) return 'outsider'
  if (norm === 'minion' || norm.includes('爪牙')) return 'minion'
  if (norm === 'demon' || norm.includes('恶魔')) return 'demon'
  if (norm === 'traveler' || norm === 'traveller' || norm.includes('旅行')) return 'traveler'
  if (norm === 'fabled' || norm.includes('传奇')) return 'fabled'
  if (norm === 'loric' || norm.includes('奇闻')) return 'loric'
  if (norm === 'unknown' || norm.includes('未知')) return 'unknown'
  return undefined
}

/**
 * Look up a role by Chinese/English name, ID, or alias across:
 * 1) the 94-role core `officialRoleLibrary` (with official night order & art URLs)
 * 2) the 205-role bundled Wiki index (Experimental, 华灯初上, 山雨欲来, Travelers)
 */
export function findCatalogRoleByName(
  rawName: string,
  locale: AppLocale = 'zh-CN',
): RoleDef | undefined {
  const cleaned = rawName.trim().replace(/^@+/, '').trim()
  if (!cleaned) return undefined

  const targetKey = normalizeRoleLookupKey(cleaned)
  if (!targetKey) return undefined

  const coreRoles = officialRoleLibrary.listSync(locale)
  for (const role of coreRoles) {
    if (
      normalizeRoleLookupKey(role.id) === targetKey ||
      normalizeRoleLookupKey(role.name) === targetKey ||
      normalizeRoleLookupKey(localizeRoleName(role, 'zh-CN')) === targetKey ||
      normalizeRoleLookupKey(localizeRoleName(role, 'en')) === targetKey
    ) {
      return { ...role }
    }
  }

  const wikiHit = lookupWikiRole({ id: cleaned, name: cleaned }, locale)
  if (wikiHit) {
    const resolved = resolveCatalogRoleFallback(wikiHit.id, locale)
    if (resolved) return { ...resolved }
  }

  const stripped = cleaned.replace(/(?:的能力|能力|角色)$/u, '').trim()
  if (stripped && stripped !== cleaned) {
    return findCatalogRoleByName(stripped, locale)
  }
  return undefined
}

/** Collect unique role names mentioned across seats, overrides, bluffs, and unambiguous log mentions. */
export function collectMentionedRoleNamesFromRawReplay(
  raw: RawImportedReplay,
  locale: AppLocale = 'zh-CN',
): MentionedRoleHint[] {
  const byKey = new Map<string, MentionedRoleHint>()
  const addRole = (nameRaw: string | undefined, factionRaw?: string) => {
    const name = nameRaw?.trim().replace(/^@+/, '').trim()
    if (!name) return
    const key = normalizeRoleLookupKey(name)
    if (!key) return
    const factionHint = parseFactionHint(factionRaw)
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, { name, ...(factionHint ? { factionHint } : {}) })
    } else if (!existing.factionHint && factionHint) {
      existing.factionHint = factionHint
    }
  }

  if (Array.isArray(raw.players)) {
    for (const seat of raw.players) {
      addRole(seat.role, seat.roleFaction)
      addRole(seat.overrideRole)
    }
  }
  if (Array.isArray(raw.demonBluffs)) {
    for (const bluff of raw.demonBluffs) {
      if (typeof bluff === 'string') addRole(bluff)
    }
  }

  // Scan events strictly for catalog-verified role names inside unambiguous syntax
  if (Array.isArray(raw.phases)) {
    const parenRoleRe = /[（(]([^）)/\n]{2,14})(?:\/([^）)/\n]{2,14}))?[）)]/g
    const actionRoleRe = /(?:获得了|失去了|变成了?|现在是|成为|以为自己是)\s*(?:善良阵营的|邪恶阵营的|善良的|邪恶的)?\s*@?([\u4e00-\u9fffA-Za-z·-]{2,14}?)(?=的能力|。|，|,|；|;|$|\s)/g

    const addIfCatalogRole = (candidate: string | undefined) => {
      const cleaned = candidate?.trim()
      if (!cleaned) return
      const hit = findCatalogRoleByName(cleaned, locale)
      if (hit) addRole(localizeRoleName(hit, locale), hit.faction)
    }

    for (const phase of raw.phases) {
      if (!Array.isArray(phase.events)) continue
      for (const item of phase.events) {
        const evText =
          typeof item === 'string'
            ? item
            : item &&
                typeof item === 'object' &&
                'text' in item &&
                typeof (item as { text?: unknown }).text === 'string'
              ? ((item as { text: string }).text)
              : ''
        if (!evText) continue
        parenRoleRe.lastIndex = 0
        let pm: RegExpExecArray | null
        while ((pm = parenRoleRe.exec(evText)) !== null) {
          addIfCatalogRole(pm[1])
          if (pm[2]) addIfCatalogRole(pm[2])
        }
        actionRoleRe.lastIndex = 0
        let am: RegExpExecArray | null
        while ((am = actionRoleRe.exec(evText)) !== null) {
          addIfCatalogRole(am[1])
        }
      }
    }
  }

  return Array.from(byKey.values())
}

function makeCustomImportedRole(hint: MentionedRoleHint): RoleDef {
  const key = normalizeRoleLookupKey(hint.name) || hint.name
  return {
    id: `custom-imp-${hashFnv1a8(key)}`,
    name: hint.name,
    faction: hint.factionHint ?? 'unknown',
    source: 'user',
  }
}

function buildAutoAssembledScript(
  raw: RawImportedReplay,
  hints: readonly MentionedRoleHint[],
  locale: AppLocale,
): ResolvedImportScript {
  const detectedScriptName =
    typeof raw.scriptName === 'string' && raw.scriptName.trim()
      ? raw.scriptName.trim()
      : undefined
  const fallbackName =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : locale === 'en'
        ? 'Auto-Assembled Script'
        : '自动识别剧本'
  const scriptName = detectedScriptName || fallbackName

  const rolesById = new Map<string, RoleDef>()
  let officialRoleCount = 0
  let customRoleCount = 0

  for (const hint of hints) {
    const official = findCatalogRoleByName(hint.name, locale)
    if (official) {
      if (!rolesById.has(official.id)) {
        rolesById.set(official.id, official)
        officialRoleCount += 1
      }
    } else {
      const custom = makeCustomImportedRole(hint)
      if (!rolesById.has(custom.id)) {
        rolesById.set(custom.id, custom)
        customRoleCount += 1
      }
    }
  }

  const roles = Array.from(rolesById.values()).sort((a, b) => {
    const diff = (FACTION_SORT_ORDER[a.faction] ?? 7) - (FACTION_SORT_ORDER[b.faction] ?? 7)
    if (diff !== 0) return diff
    return a.name.localeCompare(b.name, locale === 'en' ? 'en' : 'zh-CN')
  })

  const idSeed = `${normalizeScriptNameKey(scriptName)}:${roles.map((r) => r.id).join(',')}`
  const snapshot: ScriptSnapshot = {
    origin: { kind: 'mixed' },
    id: `auto-import-${hashFnv1a8(idSeed)}`,
    name: scriptName,
    roles,
    meta: { autoAssembledFromImport: true },
  }

  return {
    snapshot,
    source: 'auto-assembled',
    ...(detectedScriptName ? { detectedScriptName } : {}),
    officialRoleCount,
    customRoleCount,
  }
}

/**
 * Resolve the best ScriptSnapshot for an imported raw replay using 4-tier matching:
 * 1) Explicit forced script (`manual`)
 * 2) Official 5 editions (`official-match`)
 * 3) User's saved custom scripts (`library-match`)
 * 4) Automatic assembly from the 205-role official Wiki + temp custom roles (`auto-assembled`)
 */
export function resolveScriptForRawReplay(input: {
  raw: RawImportedReplay
  customScripts: readonly SavedCustomScript[]
  locale: AppLocale
  forcedScript?: { snapshot: ScriptSnapshot; savedScript?: SavedCustomScript }
}): ResolvedImportScript {
  const { raw, customScripts, locale, forcedScript } = input
  const detectedScriptName =
    typeof raw.scriptName === 'string' && raw.scriptName.trim()
      ? raw.scriptName.trim()
      : undefined

  if (forcedScript) {
    const officialRoleCount = forcedScript.snapshot.roles.filter((r) => r.source === 'official').length
    const customRoleCount = forcedScript.snapshot.roles.length - officialRoleCount
    return {
      snapshot: forcedScript.snapshot,
      ...(forcedScript.savedScript ? { savedScript: forcedScript.savedScript } : {}),
      source: 'manual',
      ...(detectedScriptName ? { detectedScriptName } : {}),
      officialRoleCount,
      customRoleCount,
    }
  }

  const hints = collectMentionedRoleNamesFromRawReplay(raw, locale)
  const detectedKey = normalizeScriptNameKey(detectedScriptName)

  type CandidateEntry = {
    snapshot: ScriptSnapshot
    savedScript?: SavedCustomScript
    source: 'official-match' | 'library-match'
    nameKeys: string[]
  }

  const officialEditions = officialRoleLibrary
    .listEditions(locale)
    .filter((ed) => ed.category !== 'collection')
  const candidates: CandidateEntry[] = [
    ...officialEditions.map((ed) => {
      const snap = officialRoleLibrary.buildEditionSnapshot(ed.id, locale)
      return {
        snapshot: snap,
        source: 'official-match' as const,
        nameKeys: [
          normalizeScriptNameKey(ed.name),
          normalizeScriptNameKey(localizeScriptName(snap, 'zh-CN')),
          normalizeScriptNameKey(localizeScriptName(snap, 'en')),
          normalizeScriptNameKey(ed.id),
        ].filter(Boolean),
      }
    }),
    ...customScripts.map((saved) => ({
      snapshot: saved.snapshot,
      savedScript: saved,
      source: 'library-match' as const,
      nameKeys: [
        normalizeScriptNameKey(saved.name),
        normalizeScriptNameKey(saved.snapshot.name),
      ].filter(Boolean),
    })),
  ]

  let best: {
    entry: CandidateEntry
    coverage: number
    matchedCount: number
    exactNameMatch: boolean
    score: number
  } | null = null

  for (const entry of candidates) {
    const matcher = buildScriptRoleMatcher(entry.snapshot.roles)
    let matchedCount = 0
    for (const hint of hints) {
      if (matcher.match(hint.name)) matchedCount += 1
    }
    const coverage = hints.length > 0 ? matchedCount / hints.length : 0
    const exactNameMatch = Boolean(detectedKey && entry.nameKeys.includes(detectedKey))
    const qualifies =
      (exactNameMatch && (hints.length === 0 || coverage >= 0.5)) ||
      (matchedCount >= 3 && coverage >= 0.72) ||
      (hints.length > 0 && coverage === 1)

    if (!qualifies) continue

    const score =
      coverage * 100 +
      (exactNameMatch ? 35 : 0) +
      (entry.source === 'library-match' ? 5 : 0) +
      Math.min(matchedCount, 15) * 0.4

    if (!best || score > best.score) {
      best = { entry, coverage, matchedCount, exactNameMatch, score }
    }
  }

  if (best) {
    const officialRoleCount = best.entry.snapshot.roles.filter((r) => r.source === 'official').length
    const customRoleCount = best.entry.snapshot.roles.length - officialRoleCount
    return {
      snapshot: best.entry.snapshot,
      ...(best.entry.savedScript ? { savedScript: best.entry.savedScript } : {}),
      source: best.entry.source,
      ...(detectedScriptName ? { detectedScriptName } : {}),
      officialRoleCount,
      customRoleCount,
      matchScore: Number(best.coverage.toFixed(2)),
    }
  }

  return buildAutoAssembledScript(raw, hints, locale)
}

/** Measure how many seated roles failed to match the currently selected script. */
export function computeScriptMismatchSummary(
  draft: Pick<ImportedReplayDraft, 'players'>,
): ScriptMismatchSummary {
  let totalSeatsWithRole = 0
  let unmatchedCount = 0
  for (const seat of draft.players) {
    if (seat.roleId || seat.rawRoleText) {
      totalSeatsWithRole += 1
      if (!seat.roleId && seat.rawRoleText) unmatchedCount += 1
    }
  }
  return {
    totalSeatsWithRole,
    unmatchedCount,
    ratio: totalSeatsWithRole > 0 ? unmatchedCount / totalSeatsWithRole : 0,
  }
}
