import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { WIKI_ROLE_INDEX } from '@/lib/wikiRoleIndex'
import type { MakerNightOrderConfig, MakerRoleItem } from './types'

export interface NightOrderEntry {
  kind: 'dusk' | 'minion-info' | 'demon-info' | 'dawn' | 'role'
  id: string
  label: string
  reminder?: string
  imageUrl?: string
  imageDataUrl?: string
  orderNum: number
  team?: MakerRoleItem['team']
  role?: MakerRoleItem
}

export interface NightOrderMismatch {
  roleId: string
  roleName: string
  phase: 'first' | 'other'
  current: number
  official: number
}

const OFFICIAL_NIGHT_BY_ID = new Map<string, { firstNight: number; otherNight: number }>()
for (const entry of officialRoleLibrary.listSync()) {
  if ((entry.firstNight ?? 0) > 0 || (entry.otherNight ?? 0) > 0) {
    OFFICIAL_NIGHT_BY_ID.set(entry.id.toLowerCase(), {
      firstNight: entry.firstNight ?? 0,
      otherNight: entry.otherNight ?? 0,
    })
  }
}
for (const entry of WIKI_ROLE_INDEX.roles) {
  const key = entry.id.toLowerCase()
  const existing = OFFICIAL_NIGHT_BY_ID.get(key)
  if (!existing) {
    OFFICIAL_NIGHT_BY_ID.set(key, {
      firstNight: entry.firstNight ?? 0,
      otherNight: entry.otherNight ?? 0,
    })
  }
}

export function getOfficialNightOrder(roleId: string): { firstNight: number; otherNight: number } | null {
  return OFFICIAL_NIGHT_BY_ID.get(roleId.toLowerCase()) ?? null
}

function applyCustomOrder(
  entries: NightOrderEntry[],
  customIds: readonly string[],
): NightOrderEntry[] {
  if (!customIds || customIds.length === 0) return entries
  const rank = new Map(customIds.map((id, idx) => [id, idx]))
  return [...entries].sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id)! : 10000
    const rb = rank.has(b.id) ? rank.get(b.id)! : 10000
    if (ra !== rb) return ra - rb
    return a.orderNum - b.orderNum
  })
}

export function computeNightOrderStrips(
  roles: readonly MakerRoleItem[],
  config?: Partial<MakerNightOrderConfig>,
): { firstNight: NightOrderEntry[]; otherNight: NightOrderEntry[] } {
  const minionPos = Math.max(0, config?.minionInfoPos ?? 1)
  const demonPos = Math.max(0, config?.demonInfoPos ?? 2)
  const showDusk = config?.showDusk !== false
  const showDawn = config?.showDawn !== false
  const showMinionInfo = config?.showMinionInfo !== false
  const showDemonInfo = config?.showDemonInfo !== false
  const hiddenFirst = new Set(config?.hiddenFirstNightIds ?? [])
  const hiddenOther = new Set(config?.hiddenOtherNightIds ?? [])

  const firstRoles: NightOrderEntry[] = roles
    .filter((r) => (r.firstNight ?? 0) > 0 && !hiddenFirst.has(r.id))
    .map((r) => ({
      kind: 'role' as const,
      id: r.id,
      label: r.name,
      reminder: r.firstNightReminder || r.ability,
      imageUrl: r.imageUrl,
      imageDataUrl: r.imageDataUrl,
      orderNum: r.firstNight ?? 0,
      team: r.team,
      role: r,
    }))
    .sort((a, b) => a.orderNum - b.orderNum || a.label.localeCompare(b.label, 'zh-Hans-CN'))

  const firstCustom = applyCustomOrder(firstRoles, config?.customFirstNightOrder ?? [])

  const firstNight: NightOrderEntry[] = showDusk
    ? [{ kind: 'dusk', id: '__dusk_first', label: '黄昏', orderNum: 0 }, ...firstCustom]
    : [...firstCustom]

  // Insert Minion Info and Demon Info at configured slots (clamped cleanly inside strip)
  const minBase = showDusk ? 1 : 0
  const clampedMinion = Math.min(firstNight.length, Math.max(minBase, minionPos - (showDusk ? 0 : 1)))
  if (showMinionInfo) {
    firstNight.splice(clampedMinion, 0, {
      kind: 'minion-info',
      id: '__minion_info',
      label: '爪牙信息',
      reminder: '唤醒所有爪牙并告知恶魔是谁；如有魔鬼代言人/其他规则按角色结算。',
      orderNum: clampedMinion,
    })
  }
  const demonTarget = demonPos + (showMinionInfo && demonPos >= minionPos ? 1 : 0) - (showDusk ? 0 : 1)
  const clampedDemon = Math.min(firstNight.length, Math.max(minBase, demonTarget))
  if (showDemonInfo) {
    firstNight.splice(clampedDemon, 0, {
      kind: 'demon-info',
      id: '__demon_info',
      label: '恶魔信息',
      reminder: '唤醒恶魔并告知爪牙是谁，展示 3 个不在场的善良角色作为伪装。',
      orderNum: clampedDemon,
    })
  }
  if (showDawn) {
    firstNight.push({ kind: 'dawn', id: '__dawn_first', label: '黎明', orderNum: 9999 })
  }

  const otherRoles: NightOrderEntry[] = roles
    .filter((r) => (r.otherNight ?? 0) > 0 && !hiddenOther.has(r.id))
    .map((r) => ({
      kind: 'role' as const,
      id: r.id,
      label: r.name,
      reminder: r.otherNightReminder || r.ability,
      imageUrl: r.imageUrl,
      imageDataUrl: r.imageDataUrl,
      orderNum: r.otherNight ?? 0,
      team: r.team,
      role: r,
    }))
    .sort((a, b) => a.orderNum - b.orderNum || a.label.localeCompare(b.label, 'zh-Hans-CN'))

  const otherCustom = applyCustomOrder(otherRoles, config?.customOtherNightOrder ?? [])

  const otherNight: NightOrderEntry[] = [
    ...(showDusk ? [{ kind: 'dusk' as const, id: '__dusk_other', label: '黄昏', orderNum: 0 }] : []),
    ...otherCustom,
    ...(showDawn ? [{ kind: 'dawn' as const, id: '__dawn_other', label: '黎明', orderNum: 9999 }] : []),
  ]

  return { firstNight, otherNight }
}

/** Return all night-acting role entries in their custom order (including hidden ones) for inspector UI. */
export function computeAllNightOrderCandidates(
  roles: readonly MakerRoleItem[],
  config?: Partial<MakerNightOrderConfig>,
): {
  firstNight: Array<NightOrderEntry & { hidden: boolean }>
  otherNight: Array<NightOrderEntry & { hidden: boolean }>
} {
  const hiddenFirst = new Set(config?.hiddenFirstNightIds ?? [])
  const hiddenOther = new Set(config?.hiddenOtherNightIds ?? [])

  const build = (phase: 'first' | 'other', hiddenSet: ReadonlySet<string>, customIds: readonly string[]) => {
    const base: NightOrderEntry[] = roles
      .filter((r) => ((phase === 'first' ? r.firstNight : r.otherNight) ?? 0) > 0)
      .map((r) => ({
        kind: 'role' as const,
        id: r.id,
        label: r.name,
        reminder: phase === 'first' ? (r.firstNightReminder || r.ability) : (r.otherNightReminder || r.ability),
        imageUrl: r.imageUrl,
        imageDataUrl: r.imageDataUrl,
        orderNum: (phase === 'first' ? r.firstNight : r.otherNight) ?? 0,
        team: r.team,
        role: r,
      }))
      .sort((a, b) => a.orderNum - b.orderNum || a.label.localeCompare(b.label, 'zh-Hans-CN'))

    return applyCustomOrder(base, customIds).map((entry) => ({
      ...entry,
      hidden: hiddenSet.has(entry.id),
    }))
  }

  return {
    firstNight: build('first', hiddenFirst, config?.customFirstNightOrder ?? []),
    otherNight: build('other', hiddenOther, config?.customOtherNightOrder ?? []),
  }
}

export function diagnoseNightOrderMismatches(
  roles: readonly MakerRoleItem[],
): NightOrderMismatch[] {
  const mismatches: NightOrderMismatch[] = []
  for (const role of roles) {
    if (role.isCustom) continue
    const official = getOfficialNightOrder(role.id)
    if (!official) continue
    const curFirst = role.firstNight ?? 0
    const curOther = role.otherNight ?? 0
    if (official.firstNight > 0 && curFirst !== official.firstNight) {
      mismatches.push({
        roleId: role.id,
        roleName: role.name,
        phase: 'first',
        current: curFirst,
        official: official.firstNight,
      })
    }
    if (official.otherNight > 0 && curOther !== official.otherNight) {
      mismatches.push({
        roleId: role.id,
        roleName: role.name,
        phase: 'other',
        current: curOther,
        official: official.otherNight,
      })
    }
  }
  return mismatches
}

export function alignNightOrderToOfficial(
  roles: readonly MakerRoleItem[],
): { roles: MakerRoleItem[]; updatedCount: number } {
  let updatedCount = 0
  const next = roles.map((role) => {
    if (role.isCustom) return role
    const official = getOfficialNightOrder(role.id)
    if (!official) return role
    const curFirst = role.firstNight ?? 0
    const curOther = role.otherNight ?? 0
    if (curFirst === official.firstNight && curOther === official.otherNight) {
      return role
    }
    updatedCount += 1
    return {
      ...role,
      firstNight: official.firstNight,
      otherNight: official.otherNight,
    }
  })
  return { roles: next, updatedCount }
}
