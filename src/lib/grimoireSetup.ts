import type { FactionId, Match, Player, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { resolveSeatRoles } from './cognitiveOverride'
import { localizeRoleDef, localizeRoleName } from './roleLocalization'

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
