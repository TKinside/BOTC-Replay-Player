import type { Match, Phase, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { findRecentExecutedPlayerId } from './abilitySuggestions'
import { resolveSeatRoles } from './cognitiveOverride'
import { parseLogText, stripTextColorMarkup } from './customTextCompose'
import { CLAIM_PREFIX_TAG, CLAIM_PREFIX_TAG_EN } from './logSubjectParse'
import { computeTableNightOrderRanks } from './nightOrder'
import type { PlayerStatusSyncResult } from './playerStatusSync'
import type { EffectivePlayer } from './playerTimeline'
import { localizeRoleName } from './roleLocalization'
import { lookupWikiRole } from './wikiRoleIndex'

export type TruthPrefillPayload =
  | { kind: 'number'; value: string; suffix?: string }
  | { kind: 'yes-no'; yesNo: 'yes' | 'no'; note?: string }
  | { kind: 'player-and-role'; playerId: string; roleId: string }
  | { kind: 'alignment'; alignment: 'good' | 'evil'; targetPlayerId?: string }
  | { kind: 'roles'; roleIds: string[] }
  | { kind: 'players'; playerIds: string[] }

export interface AbilityTruthHint {
  roleId: string
  roleName: string
  /** High-signal factual conclusion from current grimoire & logs. */
  summary: string
  /** Supporting roster / detail / red-herring or poisoning reminders. */
  detail?: string
  /** Active interference sources (drunk/poisoned/override or Vortox/Spy/Recluse). */
  interferenceWarnings: string[]
  /** Optional one-click prefill payload matching current composer input step. */
  prefill?: TruthPrefillPayload
}

export interface TruthComputeContext {
  match: Match
  phase: Phase
  actorPlayer: EffectivePlayer
  actorRole: Pick<RoleDef, 'id' | 'name' | 'ability' | 'raw'>
  allPlayers: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  selectedTargetIds?: readonly string[]
  locale?: AppLocale
}

function canonicalRoleKey(
  role: Pick<RoleDef, 'id' | 'name'> | undefined,
): string {
  if (!role) return ''
  const wiki = lookupWikiRole(role, 'zh-CN')
  if (wiki?.id) return wiki.id.toLowerCase()
  return role.id.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function seatLabel(p: EffectivePlayer, showSeatNumbers?: boolean): string {
  return showSeatNumbers ? `${p.seatIndex + 1}.${p.name}` : p.name
}

function resolveTrueRole(
  player: EffectivePlayer,
  roles: readonly RoleDef[],
): RoleDef | undefined {
  return resolveSeatRoles(player, roles).trueRole
}

function resolveTrueFaction(
  player: EffectivePlayer,
  roles: readonly RoleDef[],
): RoleDef['faction'] | undefined {
  const role = resolveTrueRole(player, roles)
  if (!role) return undefined
  if (role.faction && role.faction !== 'unknown') return role.faction
  return lookupWikiRole(role, 'zh-CN')?.faction
}

function resolveTrueAlignment(
  player: EffectivePlayer,
  roles: readonly RoleDef[],
): 'good' | 'evil' | undefined {
  if (player.alignment === 'good' || player.alignment === 'evil') {
    return player.alignment
  }
  const faction = resolveTrueFaction(player, roles)
  if (faction === 'townsfolk' || faction === 'outsider') return 'good'
  if (faction === 'minion' || faction === 'demon') return 'evil'
  return undefined
}

function isPlayerDead(
  playerId: string,
  liveStatusSync?: PlayerStatusSyncResult,
): boolean {
  return Boolean(liveStatusSync?.byPlayerId.get(playerId)?.dead)
}

/**
 * Scan active interference sources on the actor (poisoned/drunk/cognitive override)
 * and across the round table (Vortox / Spy / Recluse).
 */
export function detectInterferenceWarnings(input: {
  actorPlayer: EffectivePlayer
  actorRole: Pick<RoleDef, 'id' | 'name'>
  allPlayers: readonly EffectivePlayer[]
  roles: readonly RoleDef[]
  liveStatusSync?: PlayerStatusSyncResult
  locale?: AppLocale
}): string[] {
  const lng = input.locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const warnings: string[] = []
  const actorStatus = input.liveStatusSync?.byPlayerId.get(input.actorPlayer.id)
  if (actorStatus?.conditions.includes('poisoned')) {
    warnings.push(
      isEn ? 'Currently poisoned: false info allowed' : '自身当前中毒：可给出错误信息',
    )
  }
  if (actorStatus?.conditions.includes('drunk')) {
    warnings.push(
      isEn ? 'Currently drunk: false info allowed' : '自身当前醉酒：可给出错误信息',
    )
  }
  if (input.actorPlayer.cognitiveOverrideRoleId) {
    const overRole = input.roles.find(
      (r) => r.id === input.actorPlayer.cognitiveOverrideRoleId,
    )
    const overName = overRole
      ? localizeRoleName(overRole, lng)
      : isEn
        ? 'Override Role'
        : '认知覆盖角色'
    warnings.push(
      isEn
        ? `True role is "${overName}": has no real ability; give arbitrary info`
        : `真实角色为「${overName}」：无真能力，可按需给出信息`,
    )
  }

  const actorFaction = lookupWikiRole(input.actorRole, 'zh-CN')?.faction
  let hasVortox = false
  let hasSpy = false
  let hasRecluse = false
  for (const p of input.allPlayers) {
    const trueRole = resolveTrueRole(p, input.roles)
    const key = canonicalRoleKey(trueRole)
    if (key === 'vortox') hasVortox = true
    if (key === 'spy') hasSpy = true
    if (key === 'recluse') hasRecluse = true
  }

  if (hasVortox && (!actorFaction || actorFaction === 'townsfolk')) {
    warnings.push(
      isEn
        ? 'Vortox in play: Townsfolk info must be false'
        : '场上有「涡流」：镇民信息必须为假',
    )
  }
  if (hasSpy) {
    warnings.push(
      isEn
        ? 'Spy in play: may register as Good / Townsfolk / Outsider'
        : '场上有「间谍」：可能被探测为善良/镇民/外来者',
    )
  }
  if (hasRecluse) {
    warnings.push(
      isEn
        ? 'Recluse in play: may register as Evil / Minion / Demon'
        : '场上有「陌客」：可能被探测为邪恶/爪牙/恶魔',
    )
  }
  return warnings
}

function findReferenceDayPhaseId(
  match: Match,
  currentPhase: Phase,
): string | undefined {
  if (currentPhase.kind === 'day') return currentPhase.id
  const curIdx = match.phases.findIndex((p) => p.id === currentPhase.id)
  if (curIdx <= 0) return undefined
  for (let i = curIdx - 1; i >= 0; i--) {
    if (match.phases[i]?.kind === 'day') return match.phases[i]!.id
  }
  return undefined
}

function collectDayVotersAndNominators(
  match: Match,
  dayPhaseId: string,
  players: readonly EffectivePlayer[],
): { voterIds: Set<string>; nominatorIds: Set<string> } {
  const voterIds = new Set<string>()
  const nominatorIds = new Set<string>()

  for (const ev of match.events) {
    if (ev.phaseId !== dayPhaseId) continue

    const records = ev.payload?.voteRecords
    if (Array.isArray(records)) {
      for (const rec of records) {
        if (rec && typeof rec === 'object' && Array.isArray(rec.voterIds)) {
          for (const vid of rec.voterIds) {
            if (typeof vid === 'string' && vid) voterIds.add(vid)
          }
        }
      }
    }

    const plain = ev.text ? stripTextColorMarkup(ev.text) : ''
    if (
      !plain ||
      plain.includes(CLAIM_PREFIX_TAG) ||
      plain.includes(CLAIM_PREFIX_TAG_EN)
    ) {
      continue
    }
    const segments = parseLogText(plain, { roles: match.script.roles, players })
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      const next = segments[i + 1]
      if (seg?.kind !== 'player' || next?.kind !== 'text') continue
      const tail = next.value.replace(/^\s+/, '')
      if (/^提名了/.test(tail) || /^nominated\b/i.test(tail)) {
        nominatorIds.add(seg.player.id)
      }
      if (
        /^(?:参与了?投票|投票了|投了|投给了)/.test(tail) ||
        /^(?:voted\b|cast\b)/i.test(tail)
      ) {
        voterIds.add(seg.player.id)
      }
    }
  }

  return { voterIds, nominatorIds }
}

function findAliveNeighbors(
  sorted: readonly EffectivePlayer[],
  actorId: string,
  liveStatusSync?: PlayerStatusSyncResult,
): [EffectivePlayer, EffectivePlayer] | null {
  const idx = sorted.findIndex((p) => p.id === actorId)
  if (idx < 0 || sorted.length < 3) return null
  const n = sorted.length

  let left: EffectivePlayer | undefined
  for (let step = 1; step < n; step++) {
    const cand = sorted[(idx - step + n) % n]!
    if (!isPlayerDead(cand.id, liveStatusSync)) {
      left = cand
      break
    }
  }
  let right: EffectivePlayer | undefined
  for (let step = 1; step < n; step++) {
    const cand = sorted[(idx + step) % n]!
    if (!isPlayerDead(cand.id, liveStatusSync)) {
      right = cand
      break
    }
  }
  if (!left || !right || left.id === right.id) return null
  return [left, right]
}

function formatRoster(
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  showSeatNumbers?: boolean,
  locale: AppLocale = 'zh-CN',
): string {
  return players
    .map((p) => {
      const r = resolveTrueRole(p, roles)
      const rName = r ? localizeRoleName(r, locale) : '?'
      return `${seatLabel(p, showSeatNumbers)}(${rName})`
    })
    .join(locale === 'en' ? ', ' : '、')
}

function computeInfoRosterHint(
  roleKey: string,
  base: { roleId: string; roleName: string; interferenceWarnings: string[] },
  sorted: readonly EffectivePlayer[],
  ctx: TruthComputeContext,
  locale: AppLocale,
): AbilityTruthHint | null {
  const isEn = locale === 'en'
  const { match, actorPlayer } = ctx
  const roles = match.script.roles
  const showSeat = match.settings.showSeatNumbers
  const others = sorted.filter((p) => p.id !== actorPlayer.id)

  if (roleKey === 'washerwoman') {
    const tf = others.filter((p) => resolveTrueFaction(p, roles) === 'townsfolk')
    return {
      ...base,
      summary:
        tf.length > 0
          ? isEn
            ? `True Townsfolk in play (${tf.length})`
            : `在场真镇民（${tf.length} 位）`
          : isEn
            ? 'No other true Townsfolk found'
            : '场上暂无其他真镇民',
      detail:
        tf.length > 0
          ? formatRoster(tf, roles, showSeat, locale)
          : isEn
            ? 'Check seat role assignments'
            : '请核对座位角色指派',
    }
  }
  if (roleKey === 'librarian') {
    const outsiders = others.filter((p) => resolveTrueFaction(p, roles) === 'outsider')
    return {
      ...base,
      summary:
        outsiders.length > 0
          ? isEn
            ? `True Outsiders in play (${outsiders.length})`
            : `在场真外来者（${outsiders.length} 位）`
          : isEn
            ? 'No Outsiders in play (0)'
            : '场上没有外来者（0）',
      detail:
        outsiders.length > 0
          ? formatRoster(outsiders, roles, showSeat, locale)
          : isEn
            ? 'First night: log "No Outsiders in play"'
            : '首夜可直接记录「得知了：场上没有外来者」',
    }
  }
  if (roleKey === 'investigator') {
    const minions = others.filter((p) => resolveTrueFaction(p, roles) === 'minion')
    return {
      ...base,
      summary:
        minions.length > 0
          ? isEn
            ? `True Minions in play (${minions.length})`
            : `在场真爪牙（${minions.length} 位）`
          : isEn
            ? 'No Minions found in play'
            : '场上暂无在场爪牙',
      detail:
        minions.length > 0
          ? formatRoster(minions, roles, showSeat, locale)
          : isEn
            ? 'Check seat role assignments'
            : '请核对座位角色指派',
    }
  }
  if (roleKey === 'grandmother') {
    const good = others.filter((p) => resolveTrueAlignment(p, roles) === 'good')
    return {
      ...base,
      summary:
        good.length > 0
          ? isEn
            ? `Eligible Good Grandchild (${good.length})`
            : `可选善良孙子候选（${good.length} 位）`
          : isEn
            ? 'No Good candidates found'
            : '暂无善良候选',
      detail:
        good.length > 0
          ? formatRoster(good, roles, showSeat, locale)
          : undefined,
    }
  }
  if (roleKey === 'noble' || roleKey === 'bountyhunter') {
    const evils = others.filter((p) => resolveTrueAlignment(p, roles) === 'evil')
    return {
      ...base,
      summary:
        evils.length > 0
          ? isEn
            ? `Evil players in play (${evils.length})`
            : `在场邪恶玩家（${evils.length} 位）`
          : isEn
            ? 'No Evil players found'
            : '暂无邪恶玩家',
      detail:
        evils.length > 0
          ? formatRoster(evils, roles, showSeat, locale)
          : undefined,
    }
  }
  if (roleKey === 'knight') {
    const nonDemons = others.filter((p) => resolveTrueFaction(p, roles) !== 'demon')
    return {
      ...base,
      summary: isEn
        ? `Non-Demon players (${nonDemons.length})`
        : `非恶魔玩家共 ${nonDemons.length} 位`,
      detail:
        nonDemons.length > 0
          ? formatRoster(nonDemons.slice(0, 6), roles, showSeat, locale)
          : undefined,
    }
  }
  if (roleKey === 'steward') {
    const good = others.filter((p) => resolveTrueAlignment(p, roles) === 'good')
    return {
      ...base,
      summary:
        good.length > 0
          ? isEn
            ? `Eligible Good players (${good.length})`
            : `可选善良玩家（${good.length} 位）`
          : isEn
            ? 'No Good players found'
            : '暂无善良玩家',
      detail:
        good.length > 0
          ? formatRoster(good, roles, showSeat, locale)
          : undefined,
    }
  }
  if (roleKey === 'choirboy' || roleKey === 'king') {
    const demons = others.filter((p) => resolveTrueFaction(p, roles) === 'demon')
    const aliveList = others.filter((p) => !isPlayerDead(p.id, ctx.liveStatusSync))
    return {
      ...base,
      summary:
        roleKey === 'choirboy'
          ? demons.length > 0
            ? isEn
              ? `Demon in play: ${formatRoster(demons, roles, showSeat, locale)}`
              : `在场恶魔：${formatRoster(demons, roles, showSeat, locale)}`
            : isEn
              ? 'No Demon found in play'
              : '场上暂无恶魔'
          : isEn
            ? `Other alive players (${aliveList.length})`
            : `在世其他玩家（${aliveList.length} 位）`,
      detail:
        roleKey === 'king' && aliveList.length > 0
          ? formatRoster(aliveList.slice(0, 6), roles, showSeat, locale)
          : undefined,
    }
  }
  if (roleKey === 'highpriestess' || roleKey === 'general') {
    const alive = sorted.filter((p) => !isPlayerDead(p.id, ctx.liveStatusSync))
    const goodCount = alive.filter((p) => resolveTrueAlignment(p, roles) === 'good').length
    const evilCount = alive.filter((p) => resolveTrueAlignment(p, roles) === 'evil').length
    return {
      ...base,
      summary: isEn
        ? `Alive alignment balance: ${goodCount} Good · ${evilCount} Evil`
        : `当前存活阵营对比：善良 ${goodCount} 人 · 邪恶 ${evilCount} 人`,
    }
  }
  return null
}

/**
 * Compute an authoritative Grimoire ground-truth hint (+ optional one-click prefill)
 * for 25+ Clocktower info & investigative roles based on current round-table & log state.
 */
export function computeRoleTruthHint(
  ctx: TruthComputeContext,
  localeOverride?: AppLocale,
): AbilityTruthHint | null {
  const locale = localeOverride ?? ctx.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const sep = isEn ? ', ' : '、'
  const roleKey = canonicalRoleKey(ctx.actorRole)
  if (!roleKey) return null

  const roles = ctx.match.script.roles
  const showSeat = ctx.match.settings.showSeatNumbers
  const sorted = ctx.allPlayers.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const interferenceWarnings = detectInterferenceWarnings({
    actorPlayer: ctx.actorPlayer,
    actorRole: ctx.actorRole,
    allPlayers: sorted,
    roles,
    liveStatusSync: ctx.liveStatusSync,
    locale,
  })
  const base = {
    roleId: ctx.actorRole.id,
    roleName: localizeRoleName(
      { id: ctx.actorRole.id, name: ctx.actorRole.name },
      locale,
    ),
    interferenceWarnings,
  }

  // 1. Chef
  if (roleKey === 'chef') {
    let pairs = 0
    if (sorted.length >= 2) {
      for (let i = 0; i < sorted.length; i++) {
        const cur = sorted[i]!
        const next = sorted[(i + 1) % sorted.length]!
        if (
          resolveTrueAlignment(cur, roles) === 'evil' &&
          resolveTrueAlignment(next, roles) === 'evil'
        ) {
          pairs += 1
        }
      }
    }
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${pairs} ${pairs === 1 ? 'pair' : 'pairs'} of Evil neighbors`
        : `魔典真值：相邻邪恶玩家对数为 ${pairs}`,
      detail: isEn
        ? 'Counted around the full circular table'
        : '已按圆桌首尾相连计算真实邪恶邻座对数',
      prefill: {
        kind: 'number',
        value: String(pairs),
        suffix: isEn ? 'pairs of evil neighbors' : '对相邻邪恶玩家',
      },
    }
  }

  // 2. Empath
  if (roleKey === 'empath') {
    const neighbors = findAliveNeighbors(sorted, ctx.actorPlayer.id, ctx.liveStatusSync)
    if (!neighbors) {
      return {
        ...base,
        summary: isEn
          ? 'Fewer than 3 alive players to form neighbors'
          : '存活玩家不足 3 人，无法组成左右邻座',
      }
    }
    const evilList = neighbors.filter((p) => resolveTrueAlignment(p, roles) === 'evil')
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${evilList.length} Evil alive neighbor(s)`
        : `魔典真值：存活邻座邪恶人数为 ${evilList.length}`,
      detail: isEn
        ? `Alive neighbors: ${neighbors.map((n) => seatLabel(n, showSeat)).join(sep)}${
            evilList.length > 0
              ? ` (Evil: ${evilList.map((e) => seatLabel(e, showSeat)).join(sep)})`
              : ' (Both Good)'
          }`
        : `当前邻座：${neighbors.map((n) => seatLabel(n, showSeat)).join(sep)}${
            evilList.length > 0
              ? `（邪恶：${evilList.map((e) => seatLabel(e, showSeat)).join(sep)}）`
              : '（均为善良）'
          }`,
      prefill: {
        kind: 'number',
        value: String(evilList.length),
        suffix: isEn ? 'evil players' : '名邪恶玩家',
      },
    }
  }

  // 3. Clockmaker
  if (roleKey === 'clockmaker') {
    const n = sorted.length
    const demons = sorted.filter((p) => resolveTrueFaction(p, roles) === 'demon')
    const minions = sorted.filter((p) => resolveTrueFaction(p, roles) === 'minion')
    if (demons.length === 0 || minions.length === 0 || n === 0) {
      return {
        ...base,
        summary: isEn
          ? 'Assign both Demon and Minion to compute distance'
          : '场上尚缺恶魔或爪牙指派，暂无法计算步数距离',
      }
    }
    let minSteps = Infinity
    for (const d of demons) {
      const di = sorted.findIndex((p) => p.id === d.id)
      for (const m of minions) {
        const mi = sorted.findIndex((p) => p.id === m.id)
        const diff = Math.abs(di - mi)
        const step = Math.min(diff, n - diff)
        if (step < minSteps) minSteps = step
      }
    }
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${minSteps} step(s) from Demon to nearest Minion`
        : `魔典真值：恶魔与最近爪牙距离为 ${minSteps} 步`,
      prefill: {
        kind: 'number',
        value: String(minSteps),
        suffix: isEn ? 'steps (Demon to Minion)' : '步（恶魔与爪牙距离）',
      },
    }
  }

  // 4. Oracle
  if (roleKey === 'oracle') {
    const deadEvil = sorted.filter(
      (p) =>
        isPlayerDead(p.id, ctx.liveStatusSync) &&
        resolveTrueAlignment(p, roles) === 'evil',
    )
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${deadEvil.length} dead Evil player(s)`
        : `魔典真值：已死亡邪恶玩家共 ${deadEvil.length} 名`,
      detail:
        deadEvil.length > 0
          ? `${isEn ? 'Dead Evil: ' : '死亡邪恶：'}${formatRoster(deadEvil, roles, showSeat, locale)}`
          : isEn
            ? 'No dead Evil players currently'
            : '当前暂无死亡的邪恶玩家',
      prefill: {
        kind: 'number',
        value: String(deadEvil.length),
        suffix: isEn ? 'dead evil players' : '名死亡邪恶玩家',
      },
    }
  }

  // 5. Shugenja
  if (roleKey === 'shugenja') {
    const actorIdx = sorted.findIndex((p) => p.id === ctx.actorPlayer.id)
    const evils = sorted.filter(
      (p) => p.id !== ctx.actorPlayer.id && resolveTrueAlignment(p, roles) === 'evil',
    )
    if (actorIdx < 0 || evils.length === 0) {
      return {
        ...base,
        summary: isEn ? 'No Evil players detected' : '场上暂未检测到邪恶玩家',
      }
    }
    const n = sorted.length
    let minCw = Infinity
    let minCcw = Infinity
    for (const e of evils) {
      const ei = sorted.findIndex((p) => p.id === e.id)
      const cw = (ei - actorIdx + n) % n
      const ccw = (actorIdx - ei + n) % n
      if (cw > 0 && cw < minCw) minCw = cw
      if (ccw > 0 && ccw < minCcw) minCcw = ccw
    }
    const dir = isEn
      ? minCw === minCcw
        ? `equidistant (${minCw} steps each)`
        : minCw < minCcw
          ? `Clockwise is closer (${minCw} vs ${minCcw} steps)`
          : `Counter-clockwise is closer (${minCcw} vs ${minCw} steps)`
      : minCw === minCcw
        ? `顺时针与逆时针等距（各 ${minCw} 步）`
        : minCw < minCcw
          ? `顺时针方向更近（${minCw} 步 vs ${minCcw} 步）`
          : `逆时针方向更近（${minCcw} 步 vs ${minCw} 步）`
    return {
      ...base,
      summary: isEn ? `Grimoire Truth: nearest Evil — ${dir}` : `魔典真值：最近邪恶玩家${dir}`,
    }
  }

  // 6. Mathematician
  if (roleKey === 'mathematician') {
    const abnormal = sorted.filter((p) => {
      const st = ctx.liveStatusSync?.byPlayerId.get(p.id)
      return (
        Boolean(p.cognitiveOverrideRoleId) ||
        Boolean(st?.conditions.includes('poisoned')) ||
        Boolean(st?.conditions.includes('drunk'))
      )
    })
    return {
      ...base,
      summary: isEn
        ? `Poisoned / Drunk / Override seats: ${abnormal.length} (for reference)`
        : `场上当前处于毒/醉/认知覆盖人数：${abnormal.length}（仅供核对失灵数）`,
      detail:
        abnormal.length > 0
          ? isEn
            ? `Affected seats: ${formatRoster(abnormal, roles, showSeat, locale)}; check actual malfunctions since dusk`
            : `受影响座位：${formatRoster(abnormal, roles, showSeat, locale)}；具体数值取决于当晚能力实际是否因异常失灵`
          : undefined,
    }
  }

  // 7. Flowergirl
  if (roleKey === 'flowergirl') {
    const dayId = findReferenceDayPhaseId(ctx.match, ctx.phase)
    if (!dayId) {
      return {
        ...base,
        summary: isEn
          ? 'No Day phase recorded yet to check votes'
          : '尚未经历白天阶段，暂无投票记录可核对',
      }
    }
    const { voterIds } = collectDayVotersAndNominators(ctx.match, dayId, sorted)
    const demonVoters = sorted.filter(
      (p) => voterIds.has(p.id) && resolveTrueFaction(p, roles) === 'demon',
    )
    const voted = demonVoters.length > 0
    return {
      ...base,
      summary: isEn
        ? voted
          ? 'Grimoire Truth: Demon voted today ("Yes")'
          : 'Grimoire Truth: No Demon vote logged today ("No")'
        : voted
          ? '魔典真值：上个白天恶魔投过票（「是」）'
          : '魔典真值：上个白天未发现恶魔投票（「否」）',
      detail: voted
        ? `${isEn ? 'Demon voter(s): ' : '投票恶魔：'}${formatRoster(demonVoters, roles, showSeat, locale)}`
        : isEn
          ? `Logged voters: ${voterIds.size}`
          : `已记录投票人数：${voterIds.size} 人`,
      prefill: {
        kind: 'yes-no',
        yesNo: voted ? 'yes' : 'no',
        note: isEn ? 'a Demon voted today' : '今天有恶魔投票',
      },
    }
  }

  // 8. Town Crier
  if (roleKey === 'towncrier') {
    const dayId = findReferenceDayPhaseId(ctx.match, ctx.phase)
    if (!dayId) {
      return {
        ...base,
        summary: isEn
          ? 'No Day phase recorded yet to check nominations'
          : '尚未经历白天阶段，暂无提名记录可核对',
      }
    }
    const { nominatorIds } = collectDayVotersAndNominators(ctx.match, dayId, sorted)
    const minionNoms = sorted.filter(
      (p) => nominatorIds.has(p.id) && resolveTrueFaction(p, roles) === 'minion',
    )
    const nominated = minionNoms.length > 0
    return {
      ...base,
      summary: isEn
        ? nominated
          ? 'Grimoire Truth: A Minion nominated today ("Yes")'
          : 'Grimoire Truth: No Minion nomination logged ("No")'
        : nominated
          ? '魔典真值：上个白天有爪牙发起过提名（「是」）'
          : '魔典真值：上个白天未发现爪牙发起提名（「否」）',
      detail: nominated
        ? `${isEn ? 'Minion nominator(s): ' : '发起提名爪牙：'}${formatRoster(minionNoms, roles, showSeat, locale)}`
        : isEn
          ? `Logged nominators: ${nominatorIds.size}`
          : `已记录提名人数：${nominatorIds.size} 人`,
      prefill: {
        kind: 'yes-no',
        yesNo: nominated ? 'yes' : 'no',
        note: isEn ? 'a Minion nominated today' : '今天有爪牙提名',
      },
    }
  }

  // 9. Tea Lady
  if (roleKey === 'tealady') {
    const neighbors = findAliveNeighbors(sorted, ctx.actorPlayer.id, ctx.liveStatusSync)
    if (!neighbors) {
      return {
        ...base,
        summary: isEn
          ? 'Fewer than 3 alive players to form neighbors'
          : '存活玩家不足 3 人，无法组成左右邻座',
      }
    }
    const allGood = neighbors.every((n) => resolveTrueAlignment(n, roles) === 'good')
    return {
      ...base,
      summary: isEn
        ? allGood
          ? 'Grimoire Truth: Both alive neighbors are Good (protected)'
          : 'Grimoire Truth: Alive neighbors include Evil/unknown (not protected)'
        : allGood
          ? '魔典真值：存活左右邻座均为善良（免死生效）'
          : '魔典真值：存活邻座含邪恶或阵营未定（免死未生效）',
      detail: `${isEn ? 'Alive neighbors: ' : '当前邻座：'}${formatRoster(neighbors, roles, showSeat, locale)}`,
    }
  }

  // 10. Fortune Teller (dynamic on selected targets)
  if (roleKey === 'fortuneteller') {
    const picked = (ctx.selectedTargetIds ?? [])
      .map((id) => sorted.find((p) => p.id === id))
      .filter((p): p is EffectivePlayer => Boolean(p))
    if (picked.length === 0) {
      const demons = sorted.filter((p) => resolveTrueFaction(p, roles) === 'demon')
      return {
        ...base,
        summary: isEn
          ? 'Pick 2 players to auto-check for Demon'
          : '选择 2 名玩家后将自动核对是否含恶魔',
        detail:
          demons.length > 0
            ? isEn
              ? `Demon(s) in play: ${formatRoster(demons, roles, showSeat, locale)} (also note Red Herring)`
              : `在场恶魔：${formatRoster(demons, roles, showSeat, locale)}（请另留意红鲱鱼玩家）`
            : isEn
              ? 'Note the Red Herring player'
              : '请另留意红鲱鱼玩家',
      }
    }
    const hitDemons = picked.filter((p) => resolveTrueFaction(p, roles) === 'demon')
    const hasDemon = hitDemons.length > 0
    return {
      ...base,
      summary: isEn
        ? hasDemon
          ? 'Grimoire Truth: Selection includes a Demon (Yes)'
          : 'Grimoire Truth: No Demon in selection (No unless Red Herring)'
        : hasDemon
          ? '魔典真值：所选含恶魔（建议填「是」）'
          : '魔典真值：所选不含恶魔（若均非红鲱鱼则填「否」）',
      detail: isEn
        ? `${hasDemon ? `Matched: ${formatRoster(hitDemons, roles, showSeat, locale)} · ` : ''}Also return Yes if the Red Herring is selected`
        : `${hasDemon ? `命中：${formatRoster(hitDemons, roles, showSeat, locale)} · ` : ''}若所选包含占卜师宿敌（红鲱鱼），同样应返回「是」`,
      prefill: { kind: 'yes-no', yesNo: hasDemon ? 'yes' : 'no' },
    }
  }

  // 11. Seamstress (dynamic on 2 selected targets)
  if (roleKey === 'seamstress') {
    const picked = (ctx.selectedTargetIds ?? [])
      .slice(0, 2)
      .map((id) => sorted.find((p) => p.id === id))
      .filter((p): p is EffectivePlayer => Boolean(p))
    if (picked.length < 2) {
      return {
        ...base,
        summary: isEn
          ? 'Pick 2 other players to compare alignments'
          : '选择 2 名其他玩家后将自动比对双方阵营',
      }
    }
    const a1 = resolveTrueAlignment(picked[0]!, roles)
    const a2 = resolveTrueAlignment(picked[1]!, roles)
    if (!a1 || !a2) {
      return {
        ...base,
        summary: isEn
          ? 'Selected player alignment is undetermined'
          : '所选玩家阵营未定，无法比对同异',
      }
    }
    const same = a1 === a2
    return {
      ...base,
      summary: isEn
        ? same
          ? 'Grimoire Truth: Same alignment ("Yes")'
          : 'Grimoire Truth: Different alignments ("No")'
        : same
          ? '魔典真值：两人阵营相同（「是」）'
          : '魔典真值：两人阵营不同（「否」）',
      detail: isEn
        ? `${seatLabel(picked[0]!, showSeat)} (${a1 === 'good' ? 'Good' : 'Evil'}) vs ${seatLabel(picked[1]!, showSeat)} (${a2 === 'good' ? 'Good' : 'Evil'})`
        : `${seatLabel(picked[0]!, showSeat)}(${a1 === 'good' ? '善' : '恶'}) vs ${seatLabel(picked[1]!, showSeat)}(${a2 === 'good' ? '善' : '恶'})`,
      prefill: {
        kind: 'yes-no',
        yesNo: same ? 'yes' : 'no',
        note: isEn
          ? same
            ? 'same alignment'
            : 'different alignment'
          : same
            ? '阵营相同'
            : '阵营不同',
      },
    }
  }

  // 12. Chambermaid (dynamic on selected targets + nightOrder)
  if (roleKey === 'chambermaid') {
    const picked = (ctx.selectedTargetIds ?? [])
      .map((id) => sorted.find((p) => p.id === id))
      .filter((p): p is EffectivePlayer => Boolean(p))
    if (picked.length === 0) {
      return {
        ...base,
        summary: isEn
          ? 'Pick 2 alive players to count who woke tonight'
          : '选择 2 名存活玩家后将按本夜顺位统计唤醒人数',
      }
    }
    const ranks = computeTableNightOrderRanks(
      sorted,
      roles,
      ctx.match.script.meta,
    )
    const isFirstNight = ctx.phase.index <= 1
    const waking = picked.filter((p) => {
      const r = ranks.byPlayerId.get(p.id)
      return isFirstNight
        ? r?.firstNightRank !== undefined
        : r?.otherNightRank !== undefined
    })
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${waking.length} of ${picked.length} woke tonight due to their ability`
        : `魔典真值：本夜因自身能力唤醒 ${waking.length} 名（共查 ${picked.length} 名）`,
      detail:
        waking.length > 0
          ? isEn
            ? `Woke tonight: ${formatRoster(waking, roles, showSeat, locale)} (Drunk/override uses perceived role order)`
            : `本夜唤醒：${formatRoster(waking, roles, showSeat, locale)}（注意：酒鬼等按所认知角色顺位判定）`
          : isEn
            ? 'Neither selected player wakes tonight due to their ability'
            : '所选玩家今晚均不在夜序中被自身能力唤醒',
      prefill: {
        kind: 'number',
        value: String(waking.length),
        suffix: isEn
          ? 'players woken by their ability'
          : '名玩家因自身能力被唤醒',
      },
    }
  }

  // 13 & 14. Undertaker & Cannibal (recent daytime execution)
  if (roleKey === 'undertaker' || roleKey === 'cannibal') {
    const execId = findRecentExecutedPlayerId(ctx.match, ctx.phase.id, sorted)
    const execPlayer = execId ? sorted.find((p) => p.id === execId) : undefined
    if (!execPlayer) {
      return {
        ...base,
        summary: isEn
          ? 'No player executed by vote prior to this phase'
          : '当前阶段前暂无死于处决的玩家记录',
      }
    }
    const trueRole = resolveTrueRole(execPlayer, roles)
    const trueRoleObj = trueRole
      ? localizeRoleName(trueRole, locale)
      : isEn
        ? 'Unknown'
        : '未知'
    const align = resolveTrueAlignment(execPlayer, roles)
    if (roleKey === 'undertaker') {
      return {
        ...base,
        summary: isEn
          ? `Executed today: ${seatLabel(execPlayer, showSeat)} → True role "${trueRoleObj}"`
          : `今日死于处决：${seatLabel(execPlayer, showSeat)} → 真实角色「${trueRoleObj}」`,
        ...(trueRole
          ? {
              prefill: {
                kind: 'player-and-role',
                playerId: execPlayer.id,
                roleId: trueRole.id,
              },
            }
          : {}),
      }
    }
    const localizedAbility = trueRole
      ? isEn
        ? lookupWikiRole(trueRole, 'en')?.ability ?? trueRole.ability
        : trueRole.ability
      : undefined
    return {
      ...base,
      summary: isEn
        ? `Cannibal check: ${seatLabel(execPlayer, showSeat)} (${trueRoleObj} · ${
            align === 'evil' ? 'Evil → Cannibal is poisoned!' : 'Good'
          })`
        : `食人族承接参考：今日处决 ${seatLabel(execPlayer, showSeat)}（${trueRoleObj} · ${
            align === 'evil' ? '邪恶阵营 → 食人族中毒！' : '善良阵营'
          }）`,
      detail:
        align === 'evil'
          ? isEn
            ? 'Note: Executed player is Evil, so Cannibal is poisoned until a Good player dies by execution'
            : '注意：由于死于处决者属于邪恶阵营，食人族现在中毒（直至下位善良玩家死于处决）'
          : localizedAbility,
    }
  }

  // 15. Dreamer (dynamic on 1 chosen target)
  if (roleKey === 'dreamer') {
    const targetId = ctx.selectedTargetIds?.[0]
    const target = targetId ? sorted.find((p) => p.id === targetId) : undefined
    if (!target) {
      return {
        ...base,
        summary: isEn
          ? 'Pick 1 other player to view true role & bluff suggestion'
          : '选择 1 名其他玩家后将提示其真实角色与对立假角色建议',
      }
    }
    const trueRole = resolveTrueRole(target, roles)
    const align = resolveTrueAlignment(target, roles)
    if (!trueRole) {
      return {
        ...base,
        summary: isEn
          ? `Target "${seatLabel(target, showSeat)}" has no role assigned`
          : `目标「${seatLabel(target, showSeat)}」尚未指派角色`,
      }
    }
    const oppositeHint = isEn
      ? align === 'evil'
        ? 'Pair with 1 Good (Townsfolk / Outsider) false role'
        : 'Pair with 1 Evil (Minion / Demon) false role'
      : align === 'evil'
        ? '再搭配 1 个善良（镇民/外来者）假角色'
        : '再搭配 1 个邪恶（爪牙/恶魔）假角色'
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${seatLabel(target, showSeat)} is truly "${localizeRoleName(trueRole, locale)}"`
        : `魔典真值：${seatLabel(target, showSeat)} 的真实角色为「${localizeRoleName(trueRole, locale)}」`,
      detail: oppositeHint,
      prefill: { kind: 'roles', roleIds: [trueRole.id] },
    }
  }

  // 16. Ravenkeeper (dynamic on 1 chosen target)
  if (roleKey === 'ravenkeeper') {
    const targetId = ctx.selectedTargetIds?.[0]
    const target = targetId ? sorted.find((p) => p.id === targetId) : undefined
    if (!target) {
      return {
        ...base,
        summary: isEn
          ? 'Pick 1 player to reveal their true role'
          : '选择 1 名玩家后将提示其真实角色供一键填入',
      }
    }
    const trueRole = resolveTrueRole(target, roles)
    const trueName = trueRole
      ? localizeRoleName(trueRole, locale)
      : isEn
        ? 'Unknown'
        : '未知'
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${seatLabel(target, showSeat)} is truly "${trueName}"`
        : `魔典真值：${seatLabel(target, showSeat)} 的真实角色为「${trueName}」`,
      ...(trueRole
        ? {
            prefill: {
              kind: 'player-and-role',
              playerId: target.id,
              roleId: trueRole.id,
            },
          }
        : {}),
    }
  }

  // 17. Village Idiot (dynamic on 1 chosen target)
  if (roleKey === 'villageidiot') {
    const targetId = ctx.selectedTargetIds?.[0]
    const target = targetId ? sorted.find((p) => p.id === targetId) : undefined
    if (!target) {
      return {
        ...base,
        summary: isEn
          ? 'Pick 1 player to reveal true alignment (check drunk Idiot)'
          : '选择 1 名玩家后将直接提示其真实阵营（留意醉酒村夫）',
      }
    }
    const align = resolveTrueAlignment(target, roles)
    if (!align) {
      return {
        ...base,
        summary: isEn
          ? `Alignment of "${seatLabel(target, showSeat)}" is undetermined`
          : `目标「${seatLabel(target, showSeat)}」阵营尚未确定`,
      }
    }
    return {
      ...base,
      summary: isEn
        ? `Grimoire Truth: ${seatLabel(target, showSeat)} is ${align === 'good' ? 'Good' : 'Evil'}`
        : `魔典真值：${seatLabel(target, showSeat)} 为「${align === 'good' ? '善良' : '邪恶'}」阵营`,
      detail: isEn
        ? 'If multiple Village Idiots are in play, verify which one is Drunk'
        : '若本局有多名村夫，请核对说书人指定的醉酒村夫',
      prefill: { kind: 'alignment', alignment: align, targetPlayerId: target.id },
    }
  }

  return computeInfoRosterHint(roleKey, base, sorted, ctx, locale)
}
