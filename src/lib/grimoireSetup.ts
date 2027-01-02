import {
  FABLED_AUTO_IMPORT_PAYLOAD_KEY,
  type FactionId,
  type Match,
  type Player,
  type RoleDef,
} from '@/domain'
import wikiSpecialRolesZhRaw from '@/data/wikiSpecialRoles.json'
import wikiSpecialRolesEnRaw from '@/data/wikiSpecialRoles.en.json'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { resolveSeatRoles } from './cognitiveOverride'
import {
  getOfficialRoleChineseMeta,
  getOfficialRoleEnglishOverlay,
  localizeRoleDef,
  localizeRoleName,
} from './roleLocalization'
import { lookupWikiRole } from './wikiRoleIndex'

export interface StandardFactionDistribution {
  townsfolk: number
  outsider: number
  minion: number
  demon: number
}

export interface SetupModifierNotice {
  roleId: string
  roleName: string
  hint: string
}

export interface TableCompositionAnalysis {
  totalSeats: number
  nonTravelerCount: number
  unassignedCount: number
  actual: {
    townsfolk: number
    outsider: number
    minion: number
    demon: number
    traveler: number
    other: number
  }
  standard: StandardFactionDistribution | null
  setupModifiers: SetupModifierNotice[]
}

const KNOWN_SETUP_MODIFIERS: Record<string, { zh: string; en: string }> = {
  baron: { zh: '+2 外来者', en: '+2 Outsiders' },
  godfather: { zh: '-1/+1 外来者', en: '-1/+1 Outsider' },
  fanggu: { zh: '+1 外来者', en: '+1 Outsider' },
  vigormortis: { zh: '-1 外来者', en: '-1 Outsider' },
  balloonist: { zh: '+0/+1 外来者', en: '+0/+1 Outsider' },
  huntsman: { zh: '+落难少女', en: '+Damsel' },
  choirboy: { zh: '+国王', en: '+King' },
  kazali: { zh: '自选爪牙', en: 'Chooses Minions' },
  lordoftyphon: { zh: '邻座爪牙', en: 'Adjacent Minions' },
  atheist: { zh: '无邪恶角色', en: 'No Evil' },
  legion: { zh: '多数军团', en: 'Many Legions' },
  sentinel: { zh: '±1 外来者', en: '±1 Outsider' },
}

const FACTION_BUCKET_MAP: Readonly<
  Partial<Record<FactionId, keyof TableCompositionAnalysis['actual']>>
> = {
  townsfolk: 'townsfolk',
  outsider: 'outsider',
  minion: 'minion',
  demon: 'demon',
  traveler: 'traveler',
}

/** Official BOTC base faction counts by non-traveler player count (5–15+). */
export function getStandardFactionDistribution(
  nonTravelerCount: number,
): StandardFactionDistribution | null {
  if (!Number.isFinite(nonTravelerCount) || nonTravelerCount < 5) {
    return null
  }
  const n = Math.floor(nonTravelerCount)
  if (n === 5) return { townsfolk: 3, outsider: 0, minion: 1, demon: 1 }
  if (n === 6) return { townsfolk: 3, outsider: 1, minion: 1, demon: 1 }
  if (n <= 9) {
    return { townsfolk: 5, outsider: n - 7, minion: 1, demon: 1 }
  }
  if (n <= 12) {
    return { townsfolk: 7, outsider: n - 10, minion: 2, demon: 1 }
  }
  const demon = 1
  const minion = 3
  const townsfolk = 9
  const outsider = Math.max(0, Math.min(2, n - 13))
  return { townsfolk, outsider, minion, demon }
}

/**
 * Analyze current table faction counts (respecting `cognitiveOverrideRoleId`
 * true role) against the official distribution and surface setup-modifying roles.
 */
export function analyzeTableComposition(
  players: readonly Pick<Player, 'roleId' | 'cognitiveOverrideRoleId'>[],
  roles: readonly RoleDef[],
  locale?: AppLocale,
): TableCompositionAnalysis {
  const lng = locale ?? getCurrentLocale()
  const actual: TableCompositionAnalysis['actual'] = {
    townsfolk: 0,
    outsider: 0,
    minion: 0,
    demon: 0,
    traveler: 0,
    other: 0,
  }
  let unassignedCount = 0
  const modifierSeen = new Set<string>()
  const setupModifiers: SetupModifierNotice[] = []

  for (const seat of players) {
    const { trueRole } = resolveSeatRoles(seat, roles, lng)
    if (!trueRole) {
      unassignedCount += 1
      continue
    }
    const bucket = FACTION_BUCKET_MAP[trueRole.faction] ?? 'other'
    actual[bucket] += 1

    const normId = trueRole.id.trim().toLowerCase()
    const knownMod = KNOWN_SETUP_MODIFIERS[normId]
    const hasSetupFlag = Boolean(trueRole.raw?.setup)
    if ((knownMod || hasSetupFlag) && !modifierSeen.has(normId)) {
      modifierSeen.add(normId)
      setupModifiers.push({
        roleId: trueRole.id,
        roleName: localizeRoleName(trueRole, lng),
        hint: knownMod
          ? lng === 'en'
            ? knownMod.en
            : knownMod.zh
          : lng === 'en'
            ? 'Setup modifier'
            : '改变配置',
      })
    }
  }

  const nonTravelerCount = Math.max(0, players.length - actual.traveler)
  return {
    totalSeats: players.length,
    nonTravelerCount,
    unassignedCount,
    actual,
    standard: getStandardFactionDistribution(nonTravelerCount),
    setupModifiers,
  }
}

/** Collect all role IDs currently assigned to any seat (both perceived and cognitive-override). */
function collectInPlayRoleIdSet(
  players: readonly Pick<Player, 'roleId' | 'cognitiveOverrideRoleId'>[],
): Set<string> {
  const inPlay = new Set<string>()
  for (const p of players) {
    if (p.roleId) inPlay.add(p.roleId)
    if (p.cognitiveOverrideRoleId) inPlay.add(p.cognitiveOverrideRoleId)
  }
  return inPlay
}

/** Return good script roles (`townsfolk` + `outsider`) not currently assigned to any seat. */
export function listEligibleBluffRoles(
  roles: readonly RoleDef[],
  players: readonly Pick<Player, 'roleId' | 'cognitiveOverrideRoleId'>[],
  locale?: AppLocale,
): RoleDef[] {
  const lng = locale ?? getCurrentLocale()
  const inPlay = collectInPlayRoleIdSet(players)
  return roles
    .filter(
      (role) =>
        (role.faction === 'townsfolk' || role.faction === 'outsider') &&
        !inPlay.has(role.id),
    )
    .map((role) => localizeRoleDef(role, lng))
}

/** Return the subset of selected bluff role IDs that are currently in play on the table. */
export function findConflictingBluffRoleIds(
  bluffRoleIds: readonly string[],
  players: readonly Pick<Player, 'roleId' | 'cognitiveOverrideRoleId'>[],
): Set<string> {
  const inPlay = collectInPlayRoleIdSet(players)
  const conflicts = new Set<string>()
  for (const roleId of bluffRoleIds) {
    if (inPlay.has(roleId)) conflicts.add(roleId)
  }
  return conflicts
}

/** Compose a bilingual Setup log sentence listing the configured demon bluffs. */
export function composeDemonBluffsSetupSnippet(
  bluffRoleIds: readonly string[],
  roles: readonly RoleDef[],
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const roleIdSet = new Set(roles.map((r) => r.id))
  const validTokens = bluffRoleIds
    .filter((id) => roleIdSet.has(id))
    .map((id) => `@@${id}`)
  if (validTokens.length === 0) return ''
  return lng === 'en'
    ? `Demon bluffs: ${validTokens.join(', ')}.`
    : `恶魔伪装：${validTokens.join('、')}。`
}

interface RawSpecialRoleZh {
  id: string
  name: string
  enName?: string
  team: 'fabled' | 'loric'
  ability?: string
  reminders?: string[]
  imageUrl?: string
  firstNight?: number
  otherNight?: number
}

interface RawSpecialRoleEn {
  name: string
  team: 'fabled' | 'loric'
  ability?: string
}

function cleanSpecialRoleKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

const SPECIAL_ROLES_ZH = new Map<string, RawSpecialRoleZh>()
for (const entry of (wikiSpecialRolesZhRaw as { roles: RawSpecialRoleZh[] })
  .roles) {
  const key = cleanSpecialRoleKey(entry.id)
  if (key && !SPECIAL_ROLES_ZH.has(key)) {
    SPECIAL_ROLES_ZH.set(key, entry)
  }
}

const SPECIAL_ROLES_EN = new Map<string, RawSpecialRoleEn>()
for (const [id, entry] of Object.entries(
  (wikiSpecialRolesEnRaw as { roles: Record<string, RawSpecialRoleEn> }).roles,
)) {
  const key = cleanSpecialRoleKey(id)
  if (key && !SPECIAL_ROLES_EN.has(key)) {
    SPECIAL_ROLES_EN.set(key, entry)
  }
}

function isFabledOrLoricFaction(faction: FactionId): boolean {
  return faction === 'fabled' || faction === 'loric'
}

function normalizeAbilitySingleLine(raw: string | undefined): string {
  if (!raw) return ''
  return raw.replace(/\s*\r?\n\s*/g, ' ').trim()
}

function localizeFabledRoleDef(role: RoleDef, locale: AppLocale): RoleDef {
  const key = cleanSpecialRoleKey(role.id)
  const zh = SPECIAL_ROLES_ZH.get(key)
  const en = SPECIAL_ROLES_EN.get(key)
  if (!zh && !en) {
    return localizeRoleDef(role, locale)
  }
  const directAbility = normalizeAbilitySingleLine(role.ability)
  const localizedName =
    locale === 'en'
      ? en?.name ?? zh?.enName ?? role.name
      : zh?.name ?? role.name
  const fallbackAbility =
    locale === 'en'
      ? normalizeAbilitySingleLine(en?.ability) ||
        normalizeAbilitySingleLine(zh?.ability)
      : normalizeAbilitySingleLine(zh?.ability) ||
        normalizeAbilitySingleLine(en?.ability)
  const ability =
    directAbility && role.source !== 'official'
      ? directAbility
      : fallbackAbility || directAbility || undefined
  return {
    ...role,
    name:
      role.source === 'official' ||
      cleanSpecialRoleKey(role.name) === key ||
      role.name === zh?.name ||
      role.name === en?.name ||
      role.name === zh?.enName
        ? localizedName
        : role.name,
    ...(ability ? { ability } : {}),
  }
}

function resolveFabledRoleAbilityText(
  role: RoleDef,
  locale: AppLocale,
): string {
  const key = cleanSpecialRoleKey(role.id)
  const zhSpecial = SPECIAL_ROLES_ZH.get(key)
  const enSpecial = SPECIAL_ROLES_EN.get(key)
  const direct = normalizeAbilitySingleLine(role.ability)

  if (direct) {
    if (role.source === 'official') {
      const officialLocalized =
        locale === 'en'
          ? normalizeAbilitySingleLine(enSpecial?.ability) ||
            normalizeAbilitySingleLine(
              getOfficialRoleEnglishOverlay(role.id)?.ability,
            )
          : normalizeAbilitySingleLine(zhSpecial?.ability) ||
            normalizeAbilitySingleLine(
              getOfficialRoleChineseMeta(role.id)?.ability,
            )
      if (officialLocalized) return officialLocalized
    }
    return direct
  }

  const fromSpecial =
    locale === 'en'
      ? normalizeAbilitySingleLine(enSpecial?.ability) ||
        normalizeAbilitySingleLine(zhSpecial?.ability)
      : normalizeAbilitySingleLine(zhSpecial?.ability) ||
        normalizeAbilitySingleLine(enSpecial?.ability)
  if (fromSpecial) return fromSpecial

  const fromOfficial =
    locale === 'en'
      ? normalizeAbilitySingleLine(
          getOfficialRoleEnglishOverlay(role.id)?.ability,
        ) ||
        normalizeAbilitySingleLine(
          getOfficialRoleChineseMeta(role.id)?.ability,
        )
      : normalizeAbilitySingleLine(
          getOfficialRoleChineseMeta(role.id)?.ability,
        ) ||
        normalizeAbilitySingleLine(
          getOfficialRoleEnglishOverlay(role.id)?.ability,
        )
  if (fromOfficial) return fromOfficial

  return normalizeAbilitySingleLine(lookupWikiRole(role, locale)?.ability)
}

export function lookupOfficialSpecialFabledRole(
  roleId: string,
  locale?: AppLocale,
): RoleDef | undefined {
  const lng = locale ?? getCurrentLocale()
  const key = cleanSpecialRoleKey(roleId)
  if (!key) return undefined
  const zh = SPECIAL_ROLES_ZH.get(key)
  const en = SPECIAL_ROLES_EN.get(key)
  if (!zh && !en) return undefined
  const faction: FactionId = (zh?.team ?? en?.team) === 'loric' ? 'loric' : 'fabled'
  const ability =
    lng === 'en'
      ? normalizeAbilitySingleLine(en?.ability) ||
        normalizeAbilitySingleLine(zh?.ability)
      : normalizeAbilitySingleLine(zh?.ability) ||
        normalizeAbilitySingleLine(en?.ability)
  const resolvedId = zh?.id ?? roleId
  return {
    id: resolvedId,
    name:
      lng === 'en'
        ? en?.name ?? zh?.enName ?? zh?.name ?? roleId
        : zh?.name ?? en?.name ?? roleId,
    faction,
    iconKey: resolvedId,
    ...(ability ? { ability } : {}),
    ...(zh?.imageUrl ? { imageUrl: zh.imageUrl } : {}),
    ...(zh?.firstNight && zh.firstNight > 0 ? { firstNight: zh.firstNight } : {}),
    ...(zh?.otherNight && zh.otherNight > 0 ? { otherNight: zh.otherNight } : {}),
    source: 'official',
  }
}

/** Return the built-in official Fabled and Loric role catalog localized for `locale`. */
export function listOfficialSpecialFabledRoles(locale?: AppLocale): RoleDef[] {
  const lng = locale ?? getCurrentLocale()
  const out: RoleDef[] = []
  for (const zh of SPECIAL_ROLES_ZH.values()) {
    const def = lookupOfficialSpecialFabledRole(zh.id, lng)
    if (def) out.push(def)
  }
  return out
}

/**
 * Extract deduplicated Fabled and Loric roles (`faction === 'fabled' | 'loric'`) from a script.
 * Also rescues legacy snapshots where bare official Fabled/Loric IDs were stored as `faction: 'unknown'`.
 */
export function listScriptFabledRoles(
  roles: readonly RoleDef[],
  locale?: AppLocale,
): RoleDef[] {
  const lng = locale ?? getCurrentLocale()
  const out: RoleDef[] = []
  const seen = new Set<string>()
  for (const role of roles) {
    const specialFallback =
      role.faction === 'unknown'
        ? lookupOfficialSpecialFabledRole(role.id, lng)
        : undefined
    if (!isFabledOrLoricFaction(role.faction) && !specialFallback) continue
    if (seen.has(role.id)) continue
    seen.add(role.id)
    const resolved: RoleDef = specialFallback
      ? {
          ...specialFallback,
          ...role,
          faction: specialFallback.faction,
          name:
            role.name && role.name !== role.id
              ? role.name
              : specialFallback.name,
          ability: role.ability?.trim() || specialFallback.ability,
          iconKey: role.iconKey ?? specialFallback.iconKey,
        }
      : role
    out.push(localizeFabledRoleDef(resolved, lng))
  }
  return out
}

/**
 * Compose a Setup log snippet with each Fabled/Loric role on its own line
 * accompanied by its ability description (`@@bootlegger：能力描述` / `@@bootlegger: Ability text`).
 */
export function composeFabledSetupSnippet(
  fabledRoleIds: readonly string[],
  roles: readonly RoleDef[],
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const lines: string[] = []
  const seen = new Set<string>()

  for (const rawId of fabledRoleIds) {
    const id = rawId.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const role = roleById.get(id) ?? lookupOfficialSpecialFabledRole(id, lng)
    if (!role) continue
    const ability = resolveFabledRoleAbilityText(role, lng)
    if (ability) {
      lines.push(lng === 'en' ? `@@${id}: ${ability}` : `@@${id}：${ability}`)
    } else {
      lines.push(`@@${id}`)
    }
  }

  return lines.join('\n')
}

export interface FabledAutoImportEventDraft {
  typeId: 'announce'
  phaseId: string
  text: string
  payload: {
    [FABLED_AUTO_IMPORT_PAYLOAD_KEY]: true
    fabledRoleIds: string[]
  }
}

/**
 * Build setup-phase auto-import event drafts for Fabled / Loric roles.
 * Carries `payload: { fabledAutoImport: true, fabledRoleIds }` for safe deduplication
 * and clean replacement when switching scripts.
 */
export function buildFabledAutoImportEvents(
  fabledRoleIds: readonly string[],
  roles: readonly RoleDef[],
  setupPhaseId: string,
  locale?: AppLocale,
): FabledAutoImportEventDraft[] {
  if (!setupPhaseId) return []
  const lng = locale ?? getCurrentLocale()
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const validIds: string[] = []
  const seen = new Set<string>()
  for (const rawId of fabledRoleIds) {
    const id = rawId.trim()
    if (!id || seen.has(id)) continue
    if (!roleById.has(id) && !lookupOfficialSpecialFabledRole(id, lng)) continue
    seen.add(id)
    validIds.push(id)
  }
  if (validIds.length === 0) return []
  const text = composeFabledSetupSnippet(validIds, roles, lng)
  if (!text) return []
  return [
    {
      typeId: 'announce',
      phaseId: setupPhaseId,
      text,
      payload: {
        [FABLED_AUTO_IMPORT_PAYLOAD_KEY]: true,
        fabledRoleIds: validIds,
      },
    },
  ]
}

const GENERIC_PLACEHOLDER_PATTERNS = [
  /^\d+\s*号(?:\s*玩家)?$/u,
  /^玩家\s*\d+$/u,
  /^座位\s*\d+$/u,
  /^(?:player|seat|p)\s*\d+$/iu,
]

/** Detect auto-generated placeholder player names so frequent roster excludes them. */
export function isGenericPlaceholderPlayerName(rawName: string): boolean {
  const name = rawName.trim()
  if (!name) return true
  return GENERIC_PLACEHOLDER_PATTERNS.some((re) => re.test(name))
}

export interface FrequentPlayerEntry {
  name: string
  count: number
  lastUsedAt: string
  alreadySeated: boolean
}

export interface FrequentPlayerRoster {
  lastMatchTitle?: string
  lastMatchNames: string[]
  lastMatchRemainingNames: string[]
  frequentPlayers: FrequentPlayerEntry[]
}

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * Aggregate non-placeholder player names from previous local matches:
 * returns the most recent match roster + top 24 frequent players.
 */
export function aggregateFrequentPlayerRoster(
  matches: readonly Pick<Match, 'id' | 'title' | 'updatedAt' | 'players'>[],
  currentMatchId: string,
  existingNames: readonly string[],
  maxFrequent = 24,
): FrequentPlayerRoster {
  const seatedKeys = new Set(existingNames.map(normalizeNameKey).filter(Boolean))
  const orderedMatches = matches
    .filter((m) => m.id !== currentMatchId && m.players.length > 0)
    .slice()
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))

  let lastMatchTitle: string | undefined
  let lastMatchNames: string[] = []
  const byKey = new Map<
    string,
    { name: string; count: number; lastUsedAt: string }
  >()

  for (const m of orderedMatches) {
    const seats = m.players
      .slice()
      .sort((a, b) => a.seatIndex - b.seatIndex)
      .map((p) => p.name.trim())
      .filter((name) => !isGenericPlaceholderPlayerName(name))

    if (seats.length === 0) continue

    const dedupSeatNames: string[] = []
    const seenInMatch = new Set<string>()
    for (const name of seats) {
      const key = normalizeNameKey(name)
      if (!seenInMatch.has(key)) {
        seenInMatch.add(key)
        dedupSeatNames.push(name)
      }
      const prev = byKey.get(key)
      if (!prev) {
        byKey.set(key, { name, count: 1, lastUsedAt: m.updatedAt })
      } else {
        prev.count += 1
        if (m.updatedAt > prev.lastUsedAt) {
          prev.lastUsedAt = m.updatedAt
          prev.name = name
        }
      }
    }

    if (lastMatchNames.length === 0 && dedupSeatNames.length > 0) {
      lastMatchTitle = m.title
      lastMatchNames = dedupSeatNames
    }
  }

  const lastMatchRemainingNames = lastMatchNames.filter(
    (name) => !seatedKeys.has(normalizeNameKey(name)),
  )

  const frequentPlayers: FrequentPlayerEntry[] = Array.from(byKey.entries())
    .sort((a, b) => {
      if (b[1].count !== a[1].count) return b[1].count - a[1].count
      return a[1].lastUsedAt < b[1].lastUsedAt ? 1 : -1
    })
    .slice(0, maxFrequent)
    .map(([key, item]) => ({
      name: item.name,
      count: item.count,
      lastUsedAt: item.lastUsedAt,
      alreadySeated: seatedKeys.has(key),
    }))

  return {
    lastMatchTitle,
    lastMatchNames,
    lastMatchRemainingNames,
    frequentPlayers,
  }
}
