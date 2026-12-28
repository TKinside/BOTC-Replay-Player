import type {
  FactionId,
  ReplaceOpeningSetupPlayerInput,
  RoleDef,
  SavedCustomScript,
  ScriptSnapshot,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { isCognitiveOverrideRole } from '@/lib/cognitiveOverride'
import { normalizeScriptNameKey } from '@/lib/customScriptLibrary'
import {
  attachSavedScriptLink,
  computeScriptContentFingerprint,
  computeScriptRoleOverlap,
  findBestMatchingSavedScript,
  getSavedScriptContentHash,
  normalizeLooseScriptNameKey,
  normalizeScriptVersion,
} from '@/lib/scriptVersioning'
import { lookupWikiRole, type WikiRoleEntry } from '@/lib/wikiRoleIndex'
import { cleanRoleId, mapTeamToFaction } from './normalize'
import { officialRoleLibrary, type OfficialEditionId } from './officialRoleLibrary'
import {
  expandCompressedTownsquareRole,
  parseTownsquareScript,
  resolveCatalogRoleFallback,
} from './townsquareJson'

export interface ParsedGrimoireOpeningSeat {
  seatIndex: number
  player: ReplaceOpeningSetupPlayerInput
  grimoirePlayerId?: string
  isSeated: boolean
  unresolvedRoleLabel?: string
}

export type GrimoireStateImportErrorCode =
  | 'empty'
  | 'invalid_json'
  | 'not_grimoire_script_array'
  | 'missing_players'
  | 'no_valid_players'

export type GrimoireStateParseOutcome =
  | {
      ok: true
      scriptSnapshot: ScriptSnapshot
      scriptChanged: boolean
      scriptSourceLabel: string
      seats: ParsedGrimoireOpeningSeat[]
      demonBluffRoleIds: string[]
      cognitiveOverrideCount: number
      ignoredMidGameFlagsCount: number
      warnings: string[]
      autoAssembledScript?: boolean
      unresolvedRoleCount?: number
    }
  | {
      ok: false
      errorCode: GrimoireStateImportErrorCode
      message: string
    }

const OFFICIAL_EDITION_ALIASES: Record<string, OfficialEditionId> = {
  tb: 'tb',
  troublebrewing: 'tb',
  '暗流涌动': 'tb',
  bmr: 'bmr',
  badmoonrising: 'bmr',
  '黯月初升': 'bmr',
  snv: 'snv',
  sectsandviolets: 'snv',
  '梦殒春宵': 'snv',
  luf: 'luf',
  laissezunfaire: 'luf',
  '无上愉悦': 'luf',
  '无上愉悦·汀': 'luf',
  ngj: 'ngj',
  nogreaterjoy: 'ngj',
  '窃窃私语': 'ngj',
  '窃窃私语·汀': 'ngj',
  all: 'all-roles',
  allroles: 'all-roles',
  allofficialroles: 'all-roles',
  '全角色合集': 'all-roles',
}

const EDITION_BY_AUTHOR_RE = /^(.+?)\s+(?:by|作者[:：]?)\s+(.+)$/iu

function splitEditionTitleAndAuthor(
  rawName: string,
  rawAuthor: string,
): { name: string; author: string } {
  const cleanName = rawName.trim()
  const cleanAuthor = rawAuthor.trim()
  if (!cleanName || cleanAuthor) {
    return { name: cleanName, author: cleanAuthor }
  }
  const match = EDITION_BY_AUTHOR_RE.exec(cleanName)
  if (!match?.[1] || !match[2]) {
    return { name: cleanName, author: cleanAuthor }
  }
  return {
    name: match[1].trim(),
    author: match[2].trim(),
  }
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
}

function readString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : ''
}

function matchOfficialEditionId(raw: string): OfficialEditionId | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (OFFICIAL_EDITION_ALIASES[trimmed]) {
    return OFFICIAL_EDITION_ALIASES[trimmed]
  }
  const clean = cleanRoleId(trimmed)
  return OFFICIAL_EDITION_ALIASES[clean]
}

function buildRoleMatcher(
  scriptRoles: readonly RoleDef[],
): (rawRef: unknown) => { role?: RoleDef; rawLabel?: string } {
  const byId = new Map<string, RoleDef>()
  const byName = new Map<string, RoleDef>()
  for (const r of scriptRoles) {
    byId.set(r.id, r)
    const cleaned = cleanRoleId(r.id)
    if (cleaned) byId.set(cleaned, r)
    const zh = r.name.trim().toLowerCase()
    if (zh) byName.set(zh, r)
    const rawName = typeof r.raw?.name === 'string' ? r.raw.name.trim().toLowerCase() : ''
    if (rawName) byName.set(rawName, r)
  }

  return (rawRef: unknown) => {
    let rawId = ''
    let rawName = ''
    if (typeof rawRef === 'string') {
      rawId = rawRef.trim()
      rawName = rawId
    } else if (isPlainRecord(rawRef)) {
      const expanded = expandCompressedTownsquareRole(rawRef)
      rawId = readString(expanded.id) || readString(expanded.roleId)
      rawName = readString(expanded.name)
    }
    const label = rawName || rawId
    if (!label) return {}

    const cleanedRawId = cleanRoleId(rawId)
    const strippedRawId = cleanedRawId.replace(/old\d+$/iu, '')
    const direct =
      byId.get(rawId) ??
      (cleanedRawId ? byId.get(cleanedRawId) : undefined) ??
      (strippedRawId ? byId.get(strippedRawId) : undefined) ??
      byName.get(rawName.toLowerCase()) ??
      byName.get(label.toLowerCase())
    if (direct) return { role: direct }

    // Fallback via official catalog & Wiki index in case JSON uses English/Chinese name or alias
    const offById = officialRoleLibrary.getRoleSync(cleanRoleId(rawId || label))
    if (offById && byId.has(offById.id)) {
      return { role: byId.get(offById.id) }
    }
    const wikiHit = lookupWikiRole({ id: rawId, name: label })
    if (wikiHit) {
      const wikiCleanId = cleanRoleId(wikiHit.id)
      const hitInScript =
        byId.get(wikiHit.id) ?? (wikiCleanId ? byId.get(wikiCleanId) : undefined)
      if (hitInScript) return { role: hitInScript }
    }
    const lowerLabel = label.toLowerCase()
    for (const off of officialRoleLibrary.listSync('en')) {
      if (off.name.toLowerCase() === lowerLabel && byId.has(off.id)) {
        return { role: byId.get(off.id) }
      }
    }
    for (const off of officialRoleLibrary.listSync('zh-CN')) {
      if (off.name.toLowerCase() === lowerLabel && byId.has(off.id)) {
        return { role: byId.get(off.id) }
      }
    }

    return { rawLabel: label }
  }
}

function hasImageField(val: unknown): boolean {
  if (typeof val === 'string') return val.trim().length > 0
  if (Array.isArray(val)) {
    return val.some((item) => typeof item === 'string' && item.trim().length > 0)
  }
  return false
}

function wikiEntryToRoleDef(wikiHit: WikiRoleEntry): RoleDef {
  const setup = Boolean(wikiHit.mechanics?.timing.includes('setup'))
  return {
    id: cleanRoleId(wikiHit.id) || wikiHit.id,
    name: wikiHit.name,
    faction: wikiHit.faction,
    ability: wikiHit.ability,
    iconKey: wikiHit.id,
    ...(wikiHit.imageUrl ? { imageUrl: wikiHit.imageUrl } : {}),
    ...(typeof wikiHit.firstNight === 'number' && wikiHit.firstNight > 0
      ? { firstNight: wikiHit.firstNight }
      : {}),
    ...(typeof wikiHit.otherNight === 'number' && wikiHit.otherNight > 0
      ? { otherNight: wikiHit.otherNight }
      : {}),
    ...(wikiHit.mechanics?.reminders && wikiHit.mechanics.reminders.length > 0
      ? { reminders: wikiHit.mechanics.reminders.map((r) => r.label) }
      : {}),
    source: 'official',
    ...(setup ? { raw: { id: wikiHit.id, setup: true } } : {}),
  }
}

function resolveCatalogOrWikiById(
  rawId: string,
  lng: AppLocale,
): RoleDef | undefined {
  if (!rawId) return undefined
  const direct = resolveCatalogRoleFallback(rawId, lng)
  if (direct) return direct
  const wikiHit = lookupWikiRole({ id: rawId, name: '' }, lng)
  if (!wikiHit) return undefined
  return resolveCatalogRoleFallback(wikiHit.id, lng) ?? wikiEntryToRoleDef(wikiHit)
}

function resolveCatalogOrWikiByName(
  rawName: string,
  lng: AppLocale,
): RoleDef | undefined {
  if (!rawName) return undefined
  const wikiHit = lookupWikiRole({ id: '', name: rawName }, lng)
  if (wikiHit) {
    return resolveCatalogRoleFallback(wikiHit.id, lng) ?? wikiEntryToRoleDef(wikiHit)
  }
  return resolveCatalogRoleFallback(rawName, lng)
}

function resolveStandaloneRoleRef(
  rawRef: unknown,
  lng: AppLocale,
  defaultFaction?: FactionId,
): RoleDef | undefined {
  if (typeof rawRef === 'string') {
    const trimmed = rawRef.trim()
    if (!trimmed) return undefined
    const clean = cleanRoleId(trimmed)
    if (clean === 'meta' || clean === 'storyteller') return undefined
    const catalogHit =
      resolveCatalogOrWikiById(trimmed, lng) ??
      resolveCatalogOrWikiByName(trimmed, lng)
    if (catalogHit) return catalogHit
    if (defaultFaction && clean) {
      const parsedSingle = parseTownsquareScript(
        [{ id: trimmed, team: defaultFaction }],
        { resolveOfficial: (id) => resolveCatalogRoleFallback(id, lng) },
      )
      if (parsedSingle.ok && parsedSingle.snapshot.roles[0]) {
        return parsedSingle.snapshot.roles[0]
      }
    }
    return undefined
  }

  if (!isPlainRecord(rawRef)) return undefined

  const isCompressed = !readString(rawRef.id) && readString(rawRef['0']).length > 0
  const expanded = expandCompressedTownsquareRole(rawRef)
  const rawId = readString(expanded.id) || readString(expanded.roleId)
  const rawName = readString(expanded.name)
  const clean = cleanRoleId(rawId)

  if (clean === 'meta' || clean === 'storyteller') return undefined
  if (!rawId && !rawName) return undefined

  const editionTag = readString(expanded.edition).toLowerCase()
  const rawAbility = readString(expanded.ability)
  const factionFromObj = mapTeamToFaction(expanded.team)
  const effectiveFaction =
    factionFromObj !== 'unknown' ? factionFromObj : defaultFaction
  const hasImage = hasImageField(expanded.image)
  const isExplicitCustom = isCompressed || editionTag === 'custom'

  const catalogById = resolveCatalogOrWikiById(rawId, lng)
  if (catalogById && !isExplicitCustom) {
    return catalogById
  }

  const hasCustomBody =
    Boolean(clean) &&
    (Boolean(defaultFaction) ||
      effectiveFaction === 'fabled' ||
      effectiveFaction === 'loric' ||
      Boolean(rawName && (effectiveFaction || rawAbility || hasImage)) ||
      Boolean(rawAbility && effectiveFaction))

  if (hasCustomBody) {
    const normalizedObj: Record<string, unknown> = {
      ...expanded,
      id: rawId,
      ...(effectiveFaction && factionFromObj === 'unknown'
        ? { team: effectiveFaction }
        : {}),
    }
    const parsedSingle = parseTownsquareScript([normalizedObj], {
      resolveOfficial: (id) => resolveCatalogRoleFallback(id, lng),
    })
    if (parsedSingle.ok && parsedSingle.snapshot.roles[0]) {
      return parsedSingle.snapshot.roles[0]
    }
  }

  if (catalogById) {
    return catalogById
  }

  if (rawName) {
    return resolveCatalogOrWikiByName(rawName, lng)
  }

  return undefined
}

function collectCognitiveOverrideRolesFromReminders(
  remindersRaw: unknown,
  lng: AppLocale,
): RoleDef[] {
  if (!Array.isArray(remindersRaw)) return []
  const found: RoleDef[] = []
  const seen = new Set<string>()
  for (const item of remindersRaw) {
    let roleHint = ''
    let nameHint = ''
    if (typeof item === 'string') {
      nameHint = item.trim()
    } else if (isPlainRecord(item)) {
      roleHint = cleanRoleId(readString(item.role))
      nameHint = readString(item.name)
    }
    const probe = `${roleHint} ${nameHint}`.trim()
    if (!probe) continue
    for (const rule of REMINDER_COGNITIVE_HINTS) {
      const matchedCandidate =
        (roleHint && rule.candidateRoleIds.includes(roleHint)
          ? roleHint
          : undefined) ??
        (rule.pattern.test(probe) ? rule.candidateRoleIds[0] : undefined)
      if (!matchedCandidate || seen.has(matchedCandidate)) continue
      const roleDef = resolveCatalogRoleFallback(matchedCandidate, lng)
      if (roleDef && isCognitiveOverrideRole(roleDef)) {
        seen.add(matchedCandidate)
        found.push(roleDef)
      }
    }
  }
  return found
}

const REMINDER_COGNITIVE_HINTS: Array<{
  pattern: RegExp
  candidateRoleIds: string[]
}> = [
  {
    pattern: /(?:^drunk$|is the drunk|是酒鬼|以为自己是.*镇民)/iu,
    candidateRoleIds: ['drunk'],
  },
  {
    pattern: /(?:^lunatic$|is the lunatic|是疯子|以为自己是恶魔)/iu,
    candidateRoleIds: ['lunatic'],
  },
  {
    pattern: /(?:^marionette$|is the marionette|是提线木偶)/iu,
    candidateRoleIds: ['marionette'],
  },
]

function detectCognitiveOverrideFromReminders(
  remindersRaw: unknown,
  scriptRoles: readonly RoleDef[],
  mainRoleId: string | undefined,
): { overrideRoleId?: string; totalReminders: number } {
  if (!Array.isArray(remindersRaw)) {
    return { totalReminders: 0 }
  }
  const cognitiveInScript = scriptRoles.filter((r) => isCognitiveOverrideRole(r))
  if (cognitiveInScript.length === 0) {
    return { totalReminders: remindersRaw.length }
  }

  for (const item of remindersRaw) {
    let roleHint = ''
    let nameHint = ''
    if (typeof item === 'string') {
      nameHint = item.trim()
    } else if (isPlainRecord(item)) {
      roleHint = cleanRoleId(readString(item.role))
      nameHint = readString(item.name)
    }

    // Direct match by reminder's owner role ID if it's a cognitive override role
    if (roleHint) {
      const hit = cognitiveInScript.find((r) => cleanRoleId(r.id) === roleHint)
      if (hit && hit.id !== mainRoleId) {
        return {
          overrideRoleId: hit.id,
          totalReminders: Math.max(0, remindersRaw.length - 1),
        }
      }
    }

    // Match by standard English/Chinese reminder text
    const probe = `${roleHint} ${nameHint}`.trim()
    for (const rule of REMINDER_COGNITIVE_HINTS) {
      if (!rule.pattern.test(probe)) continue
      const hit = cognitiveInScript.find((r) =>
        rule.candidateRoleIds.includes(cleanRoleId(r.id)),
      )
      if (hit && hit.id !== mainRoleId) {
        return {
          overrideRoleId: hit.id,
          totalReminders: Math.max(0, remindersRaw.length - 1),
        }
      }
    }
  }

  return { totalReminders: remindersRaw.length }
}

/**
 * Parse online Grimoire state JSON (`clocktower.online` / Townsquare session)
 * for opening setup ONLY (script, seat roster, perceived & cognitive-override
 * roles, and demon bluffs). Mid-game death/status/reminder states are ignored.
 */
export function parseGrimoireStateJsonText(
  rawText: string,
  options: {
    currentScript: ScriptSnapshot
    savedScripts: readonly SavedCustomScript[]
    locale?: AppLocale
  },
): GrimoireStateParseOutcome {
  const lng = options.locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const trimmed = rawText.trim()
  if (!trimmed) {
    return {
      ok: false,
      errorCode: 'empty',
      message: isEn ? 'Please paste or upload a Grimoire JSON file.' : '请先粘贴或选择魔典状态 JSON 文件。',
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return {
      ok: false,
      errorCode: 'invalid_json',
      message: isEn ? 'Invalid JSON syntax.' : 'JSON 格式解析失败，请检查文件内容。',
    }
  }

  if (Array.isArray(parsed)) {
    return {
      ok: false,
      errorCode: 'not_grimoire_script_array',
      message: isEn
        ? 'This looks like a Townsquare Script array; use Script Import instead of Grimoire State Import.'
        : '检测到这是「剧本 JSON 数组」，请使用上方「导入剧本」而非「导入魔典状态」。',
    }
  }

  if (!isPlainRecord(parsed) || !Array.isArray(parsed.players)) {
    return {
      ok: false,
      errorCode: 'missing_players',
      message: isEn
        ? 'Grimoire JSON must be an object containing a "players" array.'
        : '无法识别的魔典格式：顶层对象必须包含 players 座位数组。',
    }
  }

  const warnings: string[] = []
  const editionRaw = isPlainRecord(parsed.edition) ? parsed.edition : undefined
  const editionIdRaw = editionRaw ? readString(editionRaw.id) : ''
  const parsedEditionTitle = splitEditionTitleAndAuthor(
    editionRaw ? readString(editionRaw.name) : '',
    editionRaw ? readString(editionRaw.author) : '',
  )
  const editionNameRaw = parsedEditionTitle.name
  const editionAuthorRaw = parsedEditionTitle.author

  let nextScript: ScriptSnapshot | undefined
  let scriptSourceLabel = ''

  const editionNameKey = editionNameRaw
    ? normalizeScriptNameKey(editionNameRaw)
    : ''
  const editionLooseKey = editionNameRaw
    ? normalizeLooseScriptNameKey(editionNameRaw)
    : ''
  const editionVersion = editionRaw
    ? normalizeScriptVersion(editionRaw.version)
    : undefined
  const embeddedProbeRoles: RoleDef[] = Array.isArray(parsed.roles)
    ? parsed.roles
        .map((item): RoleDef | null => {
          if (typeof item === 'string') {
            const c = cleanRoleId(item)
            return c ? { id: c, name: c, faction: 'unknown', source: 'script-json' } : null
          }
          if (isPlainRecord(item)) {
            const expanded = expandCompressedTownsquareRole(item)
            const c = cleanRoleId(readString(expanded.id))
            return c && c !== 'meta'
              ? { id: c, name: c, faction: 'unknown', source: 'script-json' }
              : null
          }
          return null
        })
        .filter((r): r is RoleDef => r !== null)
    : []
  const preMatchedSaved =
    editionNameRaw || embeddedProbeRoles.length >= 4
      ? findBestMatchingSavedScript(
          {
            name: editionNameRaw,
            version: editionVersion,
            roles: embeddedProbeRoles,
          },
          options.savedScripts,
        )
      : undefined
  const matchedLocalScript =
    preMatchedSaved?.snapshot ??
    ((editionNameKey &&
      normalizeScriptNameKey(options.currentScript.name) === editionNameKey) ||
    (editionLooseKey &&
      normalizeLooseScriptNameKey(options.currentScript.name) === editionLooseKey)
      ? options.currentScript
      : undefined)

  // Extract optional `fabled` entries (skipping `storyteller`) for custom/mixed boards
  const extraFabledEntries: Array<Record<string, unknown>> = []
  if (Array.isArray(parsed.fabled)) {
    for (const rawFabled of parsed.fabled) {
      if (typeof rawFabled === 'string') {
        const cleanF = cleanRoleId(rawFabled)
        if (cleanF && cleanF !== 'storyteller') {
          extraFabledEntries.push({ id: rawFabled.trim(), team: 'fabled' })
        }
      } else if (isPlainRecord(rawFabled)) {
        const expanded = expandCompressedTownsquareRole(rawFabled)
        const idStr = readString(expanded.id)
        if (!idStr || cleanRoleId(idStr) === 'storyteller') continue
        extraFabledEntries.push(
          typeof expanded.team === 'string' && expanded.team.trim()
            ? expanded
            : { ...expanded, team: 'fabled' },
        )
      }
    }
  }

  // 1. Official built-in edition ID
  const matchedOfficial =
    matchOfficialEditionId(editionIdRaw) ?? matchOfficialEditionId(editionNameRaw)
  if (matchedOfficial) {
    nextScript = officialRoleLibrary.buildEditionSnapshot(matchedOfficial, lng)
    scriptSourceLabel = nextScript.name
  }

  // 2. Embedded custom / mixed script `roles` array (including compressed `0..13` objects)
  if (!nextScript && Array.isArray(parsed.roles) && parsed.roles.length > 0) {
    const localRoleSource = matchedLocalScript ?? options.currentScript
    const localRoleById = new Map(localRoleSource.roles.map((r) => [r.id, r]))
    const resolveOfficialForImport = (id: string): RoleDef | undefined => {
      const stripped = id.replace(/old\d+$/iu, '')
      return (
        localRoleById.get(id) ??
        (stripped ? localRoleById.get(stripped) : undefined) ??
        resolveCatalogRoleFallback(id, lng)
      )
    }

    const authorMeta = editionAuthorRaw || matchedLocalScript?.author
    const logoMeta =
      editionRaw && typeof editionRaw.logo === 'string' && editionRaw.logo.trim()
        ? editionRaw.logo.trim()
        : matchedLocalScript?.logoUrl

    const syntheticMeta: Record<string, unknown> = {
      id: '_meta',
      name:
        editionNameRaw ||
        editionIdRaw ||
        (isEn ? 'Imported Grimoire Script' : '魔典导入剧本'),
      ...(editionVersion ? { version: editionVersion } : {}),
      ...(authorMeta ? { author: authorMeta } : {}),
      ...(logoMeta ? { logo: logoMeta } : {}),
    }

    const existingEmbeddedIds = new Set<string>()
    for (const item of parsed.roles) {
      if (typeof item === 'string') {
        const c = cleanRoleId(item)
        if (c) existingEmbeddedIds.add(c)
      } else if (isPlainRecord(item)) {
        const expanded = expandCompressedTownsquareRole(item)
        const c = cleanRoleId(readString(expanded.id))
        if (c && c !== 'meta') existingEmbeddedIds.add(c)
      }
    }
    const mergedRoles = [...parsed.roles]
    for (const fab of extraFabledEntries) {
      const c = cleanRoleId(readString(fab.id))
      if (c && !existingEmbeddedIds.has(c)) {
        existingEmbeddedIds.add(c)
        mergedRoles.push(fab)
      }
    }

    const scriptRes = parseTownsquareScript([syntheticMeta, ...mergedRoles], {
      resolveOfficial: resolveOfficialForImport,
    })
    if (scriptRes.ok) {
      const postMatchedSaved = findBestMatchingSavedScript(
        scriptRes.snapshot,
        options.savedScripts,
      )
      let shouldAttachSaved = false
      if (postMatchedSaved) {
        const sameHash =
          computeScriptContentFingerprint(scriptRes.snapshot) ===
          getSavedScriptContentHash(postMatchedSaved)
        if (sameHash) {
          shouldAttachSaved = true
        } else {
          const { overlap, jaccard } = computeScriptRoleOverlap(
            scriptRes.snapshot.roles,
            postMatchedSaved.snapshot.roles,
          )
          const sameLooseName =
            Boolean(editionLooseKey) &&
            normalizeLooseScriptNameKey(postMatchedSaved.name) === editionLooseKey
          shouldAttachSaved =
            (jaccard >= 0.85 && overlap >= 4) ||
            (sameLooseName && jaccard >= 0.8 && overlap >= 2)
        }
      }
      nextScript =
        postMatchedSaved && shouldAttachSaved
          ? attachSavedScriptLink(scriptRes.snapshot, postMatchedSaved)
          : scriptRes.snapshot
      scriptSourceLabel = nextScript.name
      warnings.push(...scriptRes.warnings)
    }
  }

  // 3. Match saved custom script by best version/role match
  if (!nextScript && preMatchedSaved) {
    nextScript = attachSavedScriptLink(preMatchedSaved.snapshot, preMatchedSaved)
    scriptSourceLabel = preMatchedSaved.name
  }

  // Merge extra fabled/loric roles into official/saved scripts when exported alongside `fabled`
  if (nextScript && Array.isArray(parsed.fabled) && parsed.fabled.length > 0) {
    const existingIds = new Set(nextScript.roles.map((r) => r.id))
    const mergedFabledRoles: RoleDef[] = []
    for (const rawFabled of parsed.fabled) {
      const resolved = resolveStandaloneRoleRef(rawFabled, lng, 'fabled')
      if (resolved && !existingIds.has(resolved.id)) {
        existingIds.add(resolved.id)
        mergedFabledRoles.push(resolved)
      }
    }
    if (mergedFabledRoles.length > 0) {
      nextScript = {
        ...nextScript,
        roles: [...nextScript.roles, ...mergedFabledRoles],
      }
    }
  }

  // 4. Dynamically synthesize a script from seats/bluffs/fabled when no official/embedded/saved script matched
  let autoAssembledScript = false
  if (!nextScript) {
    const synthesizedRoles: RoleDef[] = []
    const synthesizedIds = new Set<string>()
    const addSynthesized = (roleDef: RoleDef | undefined) => {
      if (!roleDef || synthesizedIds.has(roleDef.id)) return
      synthesizedIds.add(roleDef.id)
      synthesizedRoles.push(roleDef)
    }

    for (const rawPlayer of parsed.players) {
      if (!isPlainRecord(rawPlayer)) continue
      addSynthesized(resolveStandaloneRoleRef(rawPlayer.role, lng))
      const combinedReminders = [
        ...(Array.isArray(rawPlayer.reminders) ? rawPlayer.reminders : []),
        ...(Array.isArray(rawPlayer.stReminders) ? rawPlayer.stReminders : []),
      ]
      for (const cogRole of collectCognitiveOverrideRolesFromReminders(
        combinedReminders,
        lng,
      )) {
        addSynthesized(cogRole)
      }
    }

    if (Array.isArray(parsed.bluffs)) {
      for (const rawBluff of parsed.bluffs) {
        addSynthesized(resolveStandaloneRoleRef(rawBluff, lng))
      }
    }

    if (Array.isArray(parsed.fabled)) {
      for (const rawFabled of parsed.fabled) {
        addSynthesized(resolveStandaloneRoleRef(rawFabled, lng, 'fabled'))
      }
    }

    if (synthesizedRoles.length > 0) {
      autoAssembledScript = true
      const rawTitle =
        editionNameRaw ||
        (editionIdRaw && cleanRoleId(editionIdRaw) !== 'custom'
          ? editionIdRaw
          : '')
      const scriptName =
        rawTitle ||
        (isEn ? 'Auto-Assembled Grimoire Script' : '魔典自动拼装剧本')
      const logoMeta =
        editionRaw &&
        typeof editionRaw.logo === 'string' &&
        editionRaw.logo.trim()
          ? editionRaw.logo.trim()
          : undefined
      nextScript = {
        origin: { kind: 'townsquare-json' },
        id: cleanRoleId(scriptName) || 'custom',
        name: scriptName,
        ...(editionVersion ? { version: editionVersion } : {}),
        ...(editionAuthorRaw ? { author: editionAuthorRaw } : {}),
        ...(logoMeta ? { logoUrl: logoMeta } : {}),
        roles: synthesizedRoles,
        meta: {
          id: '_meta',
          name: scriptName,
          ...(editionVersion ? { version: editionVersion } : {}),
          ...(editionAuthorRaw ? { author: editionAuthorRaw } : {}),
          ...(logoMeta ? { logo: logoMeta } : {}),
          autoAssembled: true,
        },
      }
      scriptSourceLabel = nextScript.name
      const displayLabel = editionNameRaw || editionIdRaw || nextScript.name
      warnings.push(
        isEn
          ? `Edition "${displayLabel}" is not in the library and has no embedded script; auto-assembled ${synthesizedRoles.length} role(s) from seats/bluffs.`
          : `未在剧本库中找到「${displayLabel}」且魔典未附带完整角色表，已根据在座角色与伪装自动拼装 ${synthesizedRoles.length} 个角色。`,
      )
    }
  }

  // 5. Fallback to current script only when zero roles can be resolved at all
  if (!nextScript) {
    nextScript = options.currentScript
    scriptSourceLabel = nextScript.name
    if (editionNameRaw || editionIdRaw) {
      warnings.push(
        isEn
          ? `Edition "${editionNameRaw || editionIdRaw}" is not built-in or saved; keeping current script "${nextScript.name}".`
          : `未找到匹配剧本「${editionNameRaw || editionIdRaw}」，已沿用当前剧本「${nextScript.name}」映射角色。`,
      )
    }
  }

  // Auto-resolve & append valid out-of-script seat/bluff roles instead of dropping them
  let matchRole = buildRoleMatcher(nextScript.roles)
  const existingRoleIds = new Set(nextScript.roles.map((r) => r.id))
  const autoMergedRoles: RoleDef[] = []
  const tryAutoMergeRole = (rawRef: unknown) => {
    const hit = matchRole(rawRef)
    if (hit.role || !hit.rawLabel) return
    const resolved = resolveStandaloneRoleRef(rawRef, lng)
    if (resolved && !existingRoleIds.has(resolved.id)) {
      existingRoleIds.add(resolved.id)
      autoMergedRoles.push(resolved)
    }
  }

  for (const rawPlayer of parsed.players) {
    if (!isPlainRecord(rawPlayer)) continue
    tryAutoMergeRole(rawPlayer.role)
  }
  if (Array.isArray(parsed.bluffs)) {
    for (const rawBluff of parsed.bluffs) {
      tryAutoMergeRole(rawBluff)
    }
  }

  if (autoMergedRoles.length > 0) {
    nextScript = {
      ...nextScript,
      roles: [...nextScript.roles, ...autoMergedRoles],
    }
    matchRole = buildRoleMatcher(nextScript.roles)
    const mergedLabels = autoMergedRoles
      .map((r) => r.name || r.id)
      .join(isEn ? ', ' : '、')
    warnings.push(
      isEn
        ? `Auto-merged ${autoMergedRoles.length} out-of-script role(s) into "${nextScript.name}": ${mergedLabels}.`
        : `已自动补入 ${autoMergedRoles.length} 个剧本外角色到「${nextScript.name}」：${mergedLabels}。`,
    )
  }

  const sameRoleIds =
    nextScript.roles.length === options.currentScript.roles.length &&
    nextScript.roles.every((r, i) => r.id === options.currentScript.roles[i]?.id)
  const scriptChanged =
    nextScript !== options.currentScript &&
    (autoAssembledScript ||
      nextScript.id !== options.currentScript.id ||
      nextScript.name !== options.currentScript.name ||
      !sameRoleIds)

  const seats: ParsedGrimoireOpeningSeat[] = []
  let cognitiveOverrideCount = 0
  let ignoredMidGameFlagsCount = 0
  let unresolvedRoleCount = 0

  parsed.players.forEach((rawPlayer, idx) => {
    if (!isPlainRecord(rawPlayer)) return
    const rawId = readString(rawPlayer.id)
    const isSeated = rawId.length > 0
    const rawName = readString(rawPlayer.name)
    const fallbackName = isEn ? `Player ${idx + 1}` : `玩家${idx + 1}`
    const name = rawName || fallbackName

    const roleHit = matchRole(rawPlayer.role)
    const roleId = roleHit.role?.id
    if (roleHit.rawLabel && !roleHit.role) {
      unresolvedRoleCount += 1
      warnings.push(
        isEn
          ? `Seat ${idx + 1} (${name}): role "${roleHit.rawLabel}" is not in "${nextScript.name}" and was left unassigned.`
          : `第 ${idx + 1} 座（${name}）：角色「${roleHit.rawLabel}」不在当前剧本内，已保留空角色待手选。`,
      )
    }

    if (rawPlayer.isDead === true) ignoredMidGameFlagsCount += 1
    if (rawPlayer.isVoteless === true) ignoredMidGameFlagsCount += 1
    if (rawPlayer.isSecretVoteless === true) ignoredMidGameFlagsCount += 1

    const combinedReminders = [
      ...(Array.isArray(rawPlayer.reminders) ? rawPlayer.reminders : []),
      ...(Array.isArray(rawPlayer.stReminders) ? rawPlayer.stReminders : []),
    ]
    const reminderCheck = detectCognitiveOverrideFromReminders(
      combinedReminders.length > 0 ? combinedReminders : undefined,
      nextScript.roles,
      roleId,
    )
    ignoredMidGameFlagsCount += reminderCheck.totalReminders
    if (reminderCheck.overrideRoleId) {
      cognitiveOverrideCount += 1
    }

    seats.push({
      seatIndex: seats.length,
      player: {
        name,
        ...(roleId ? { roleId } : {}),
        ...(reminderCheck.overrideRoleId
          ? { cognitiveOverrideRoleId: reminderCheck.overrideRoleId }
          : {}),
      },
      ...(rawId ? { grimoirePlayerId: rawId } : {}),
      isSeated,
      ...(roleHit.rawLabel && !roleHit.role
        ? { unresolvedRoleLabel: roleHit.rawLabel }
        : {}),
    })
  })

  if (seats.length === 0) {
    return {
      ok: false,
      errorCode: 'no_valid_players',
      message: isEn
        ? 'No valid player entries were found in the Grimoire JSON.'
        : '魔典 JSON 中未找到有效的玩家座位数据。',
    }
  }

  const demonBluffRoleIds: string[] = []
  const seenBluff = new Set<string>()
  if (Array.isArray(parsed.bluffs)) {
    for (const rawBluff of parsed.bluffs) {
      const hit = matchRole(rawBluff)
      if (hit.role && !seenBluff.has(hit.role.id)) {
        seenBluff.add(hit.role.id)
        demonBluffRoleIds.push(hit.role.id)
        if (demonBluffRoleIds.length >= 3) break
      }
    }
  }

  return {
    ok: true,
    scriptSnapshot: nextScript,
    scriptChanged,
    scriptSourceLabel,
    seats,
    demonBluffRoleIds,
    cognitiveOverrideCount,
    ignoredMidGameFlagsCount,
    warnings,
    autoAssembledScript,
    unresolvedRoleCount,
  }
}
