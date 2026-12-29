import { MAKER_TEAM_ORDER, type MakerRoleItem, type MakerRoleTeam } from './types'

/**
 * Standard Amy Order (SAO) bucket rank for bilingual ability texts:
 *   0: You start knowing / 在你的首个夜晚 / 游戏开始时
 *   1: Each night / 每个夜晚 (without *)
 *   2: Each night* / 每个夜晚*
 *   3: Each day / 每个白天
 *   4: Once per game / 每局游戏限一次
 *   5: Triggered / conditional (当 / 如果 / 每当 / When / If)
 *   6: Passive / setup / remainder
 */
export function getSaoBucketRank(ability: string): number {
  const text = (ability || '').trim()
  const lower = text.toLowerCase()

  if (
    /^在你的首个夜晚/.test(text) ||
    /^首个夜晚/.test(text) ||
    /^在游戏开始时/.test(text) ||
    /^游戏开始时/.test(text) ||
    lower.startsWith('you start knowing')
  ) {
    return 0
  }

  if (/^每个夜晚\*/.test(text) || lower.startsWith('each night*')) {
    return 2
  }

  if (/^每个夜晚/.test(text) || lower.startsWith('each night')) {
    return 1
  }

  if (/^每个白天/.test(text) || lower.startsWith('each day')) {
    return 3
  }

  if (
    /每局游戏限一次/.test(text) ||
    /限一次/.test(text) ||
    lower.startsWith('once per game')
  ) {
    return 4
  }

  if (
    /^(如果|当|每当|若)/.test(text) ||
    lower.startsWith('if ') ||
    lower.startsWith('when ')
  ) {
    return 5
  }

  return 6
}

const TEAM_RANK: Readonly<Record<MakerRoleTeam, number>> = Object.fromEntries(
  MAKER_TEAM_ORDER.map((team, idx) => [team, idx]),
) as Record<MakerRoleTeam, number>

/**
 * Sort roles by faction order and Standard Amy Order (SAO) within each faction.
 * Does not mutate the input array.
 */
export function sortRolesBySao(roles: readonly MakerRoleItem[]): MakerRoleItem[] {
  return [...roles].sort((a, b) => {
    const teamDiff = (TEAM_RANK[a.team] ?? 99) - (TEAM_RANK[b.team] ?? 99)
    if (teamDiff !== 0) return teamDiff

    // Apply SAO ordering to core four teams; keep travelers/fabled/loric grouped by name
    if (a.team === 'townsfolk' || a.team === 'outsider' || a.team === 'minion' || a.team === 'demon') {
      const bucketDiff = getSaoBucketRank(a.ability) - getSaoBucketRank(b.ability)
      if (bucketDiff !== 0) return bucketDiff
      const lenDiff = (a.ability || '').length - (b.ability || '').length
      if (lenDiff !== 0) return lenDiff
    }

    return a.name.localeCompare(b.name, 'zh-Hans-CN')
  })
}
