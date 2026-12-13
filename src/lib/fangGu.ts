import type { GameEvent, Match, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  parseLogText,
  stripTextColorMarkup,
} from './customTextCompose'
import {
  CLAIM_PREFIX_TAG,
  CLAIM_PREFIX_TAG_EN,
  resolveSubjectClauses,
} from './logSubjectParse'
import { readGlobalFangGuJumpOverride } from './playerStatusSync'
import {
  derivePlayerTimeline,
  extractPlayerStateChanges,
  type EffectivePlayer,
  type PlayerTimeline,
} from './playerTimeline'
import { localizeRoleName } from './roleLocalization'
import { lookupWikiRole } from './wikiRoleIndex'

export const FANG_GU_ROLE_ID = 'fanggu'
export const FANG_GU_JUMP_PAYLOAD_KEY = 'fangGuJump'

export type FangGuChooseEffectMode = 'kill' | 'jump' | 'none'

export interface FangGuJumpState {
  /** Effective global once-per-game conversion used flag (manual override or auto-derived). */
  used: boolean
  /** Auto-derived from match logs & structured payloads up to the target phase. */
  autoUsed: boolean
  /** Explicit manual global override when toggled in Seat Status Manager. */
  manualOverride?: boolean
  triggerEventId?: string
  triggerPhaseId?: string
  fromPlayerId?: string
  toPlayerId?: string
}

function normalizeRoleToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')
}

/** Return true if a role definition represents the official Fang Gu demon. */
export function isFangGuRole(
  role?: Pick<RoleDef, 'id' | 'name' | 'ability' | 'raw'>,
): boolean {
  if (!role) return false
  if (normalizeRoleToken(role.id) === FANG_GU_ROLE_ID) return true
  const normName = normalizeRoleToken(role.name)
  if (normName === '方古' || normName === FANG_GU_ROLE_ID) return true
  const wiki = lookupWikiRole(role, 'zh-CN')
  return wiki?.id === FANG_GU_ROLE_ID
}

/** Resolve a player's effective true role (`cognitiveOverrideRoleId` takes precedence over `roleId`). */
export function resolveEffectiveTrueRole(
  player: Pick<EffectivePlayer, 'roleId' | 'cognitiveOverrideRoleId'> | undefined,
  roles: readonly RoleDef[],
): RoleDef | undefined {
  if (!player) return undefined
  const trueId = player.cognitiveOverrideRoleId ?? player.roleId
  if (!trueId) return undefined
  return roles.find((r) => r.id === trueId)
}

/** Return true if a player holds Fang Gu as their true role or as a gained ability. */
export function playerHasFangGuAbility(
  player:
    | Pick<EffectivePlayer, 'roleId' | 'cognitiveOverrideRoleId' | 'gainedAbilities'>
    | undefined,
  roles: readonly RoleDef[],
): boolean {
  if (!player) return false
  const trueRole = resolveEffectiveTrueRole(player, roles)
  if (isFangGuRole(trueRole)) return true
  if (!player.gainedAbilities || player.gainedAbilities.length === 0) {
    return false
  }
  const roleById = new Map(roles.map((r) => [r.id, r]))
  for (const gained of player.gainedAbilities) {
    if (gained.kind !== 'role') continue
    const resolved = roleById.get(gained.roleId)
    if (isFangGuRole(resolved ?? { id: gained.roleId, name: gained.roleName })) {
      return true
    }
  }
  return false
}

/** Return true when the player's true character faction is Outsider (including Drunk overrides). */
export function isTrueOutsider(
  player: Pick<EffectivePlayer, 'roleId' | 'cognitiveOverrideRoleId'> | undefined,
  roles: readonly RoleDef[],
): boolean {
  const trueRole = resolveEffectiveTrueRole(player, roles)
  if (!trueRole) return false
  if (trueRole.faction === 'outsider') return true
  if (trueRole.faction === 'unknown') {
    return lookupWikiRole(trueRole, 'zh-CN')?.faction === 'outsider'
  }
  return false
}

function orderScopedEvents(match: Match, upToPhaseId?: string): GameEvent[] {
  const stopIdx = upToPhaseId
    ? match.phases.findIndex((p) => p.id === upToPhaseId)
    : -1
  const scopedPhases =
    stopIdx >= 0 ? match.phases.slice(0, stopIdx + 1) : match.phases
  const ordered: GameEvent[] = []
  const seen = new Set<string>()
  for (const phase of scopedPhases) {
    for (const ev of match.events) {
      if (ev.phaseId !== phase.id) continue
      ordered.push(ev)
      seen.add(ev.id)
    }
  }
  if (stopIdx < 0) {
    for (const ev of match.events) {
      if (!seen.has(ev.id)) ordered.push(ev)
    }
  }
  return ordered
}

function hasActorDeathInSameEvent(
  event: GameEvent,
  plainText: string,
  fangGuActorIds: ReadonlySet<string>,
  targetPlayerId: string,
  roles: readonly RoleDef[],
  beforePlayers: readonly EffectivePlayer[],
): string | undefined {
  if (fangGuActorIds.size === 0) return undefined
  if (plainText) {
    const segments = parseLogText(plainText, { roles, players: beforePlayers })
    const clauses = resolveSubjectClauses(segments, roles, beforePlayers)
    for (const clause of clauses) {
      if (clause.isClaimedAction) continue
      const actorPid = clause.playerIds.find(
        (pid) => pid !== targetPlayerId && fangGuActorIds.has(pid),
      )
      if (!actorPid) continue
      const trimmed = clause.predicateText.replace(/^\s+/, '')
      const afterPlayer = segments[clause.predicateSegIndex + 1]
      const afterText = segments[clause.predicateSegIndex + 2]
      const isSubDeath =
        (trimmed === '代替' &&
          afterPlayer?.kind === 'player' &&
          afterText?.kind === 'text' &&
          afterText.value.replace(/^\s+/, '').startsWith('死亡')) ||
        (/^died\s+(?:instead\s+of|in\s+place\s+of)\s*$/i.test(trimmed) &&
          afterPlayer?.kind === 'player')
      if (isSubDeath) return actorPid

      const head = (trimmed.split(/[。！？.!?\n]/)[0] ?? trimmed).split(
        /[，,；;]/,
      )[0]!
      const isNegated =
        /(?:不会死亡|没有死亡|未死亡|免于死亡|未死|\bdid\s+not\s+die\b|\bsurvived\b)/i.test(
          head,
        )
      if (
        !isNegated &&
        (/^(?:再次|又)?(?:死亡了|死亡(?:$|[\s：:(（]))/.test(head) ||
          /^(?:to\s+die\b|(?:again\s+)?died(?:$|[\s.,;:(!?]))/i.test(head))
      ) {
        return actorPid
      }
    }
  }

  if (event.statusApply) {
    for (const patch of event.statusApply) {
      if (
        (patch.op === 'add' || patch.op === 'replace') &&
        patch.statusId === 'dead' &&
        patch.playerId !== targetPlayerId &&
        fangGuActorIds.has(patch.playerId)
      ) {
        return patch.playerId
      }
    }
  }

  return undefined
}

/**
 * Derive whether the global once-per-game Fang Gu Outsider conversion has already
 * occurred in the match (up to `upToPhaseId`, optionally excluding `excludeEventId`).
 * Only genuine Fang Gu jumps count — Scarlet Woman, Pit-Hag, Barber, or claimed logs do not.
 */
export function deriveGlobalFangGuJumpState(
  match: Match,
  opts?: {
    upToPhaseId?: string
    excludeEventId?: string
    timeline?: PlayerTimeline
  },
): FangGuJumpState {
  const timeline = opts?.timeline ?? derivePlayerTimeline(match)
  const scopedEvents = orderScopedEvents(match, opts?.upToPhaseId)
  const roleById = new Map(match.script.roles.map((r) => [r.id, r]))

  let autoUsed = false
  let triggerEventId: string | undefined
  let triggerPhaseId: string | undefined
  let fromPlayerId: string | undefined
  let toPlayerId: string | undefined

  for (const event of scopedEvents) {
    if (opts?.excludeEventId && event.id === opts.excludeEventId) continue

    if (event.payload?.[FANG_GU_JUMP_PAYLOAD_KEY] === true) {
      autoUsed = true
      triggerEventId = event.id
      triggerPhaseId = event.phaseId
      fromPlayerId = event.actorPlayerIds?.[0]
      toPlayerId = event.targetPlayerIds?.[0]
      break
    }

    const plainText = event.text ? stripTextColorMarkup(event.text) : ''
    if (!plainText) continue
    const trimmed = plainText.trim()
    if (trimmed.startsWith('昨晚') || /^Last\s+night\b/i.test(trimmed)) {
      continue
    }

    const unClaimedText = plainText
      .split(/(?<=[。！？.!?\n])/)
      .filter(
        (sentence) =>
          !sentence.includes(CLAIM_PREFIX_TAG) &&
          !sentence.includes(CLAIM_PREFIX_TAG_EN),
      )
      .join('')
      .trim()
    if (!unClaimedText) continue

    const beforePlayers =
      timeline.playersBeforeEvent.get(event.id) ?? timeline.initialPlayers
    const changes = extractPlayerStateChanges(unClaimedText, {
      roles: match.script.roles,
      players: beforePlayers,
      fallbackActorPlayerId: event.actorPlayerIds?.[0],
    })
    const becameFangGuChange = changes.find((change) => {
      if (!change.roleId) return false
      const targetRole =
        roleById.get(change.roleId) ??
        ({ id: change.roleId, name: change.roleId } as const)
      return isFangGuRole(targetRole)
    })
    if (!becameFangGuChange) continue

    const fangGuBeforeIds = new Set(
      beforePlayers
        .filter((p) => playerHasFangGuAbility(p, match.script.roles))
        .map((p) => p.id),
    )
    const deadFangGuActorId = hasActorDeathInSameEvent(
      event,
      unClaimedText,
      fangGuBeforeIds,
      becameFangGuChange.playerId,
      match.script.roles,
      beforePlayers,
    )
    if (deadFangGuActorId) {
      autoUsed = true
      triggerEventId = event.id
      triggerPhaseId = event.phaseId
      fromPlayerId = deadFangGuActorId
      toPlayerId = becameFangGuChange.playerId
      break
    }
  }

  const manualOverride = readGlobalFangGuJumpOverride(match)
  const used = manualOverride !== undefined ? manualOverride : autoUsed

  return {
    used,
    autoUsed,
    ...(manualOverride !== undefined ? { manualOverride } : {}),
    ...(triggerEventId
      ? {
          triggerEventId,
          triggerPhaseId,
          fromPlayerId,
          toPlayerId,
        }
      : {}),
  }
}

/**
 * Determine the smart default outcome mode when a Fang Gu actor picks target player(s):
 * - Impaired / suppressed actors default to `'none'`
 * - Single true Outsider with unused global conversion defaults to `'jump'`
 * - Otherwise defaults to normal `'kill'`
 */
export function resolveDefaultFangGuMode(input: {
  targetIds: readonly string[]
  players: readonly EffectivePlayer[]
  roles: readonly RoleDef[]
  fangGuJumpUsed: boolean
  suppressAutoSync?: boolean
}): FangGuChooseEffectMode {
  if (input.suppressAutoSync) return 'none'
  if (input.targetIds.length === 1) {
    const target = input.players.find((p) => p.id === input.targetIds[0])
    if (isTrueOutsider(target, input.roles) && !input.fangGuJumpUsed) {
      return 'jump'
    }
  }
  return 'kill'
}

export function resolveFangGuRoleMention(
  scriptRoles: readonly RoleDef[],
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const found = scriptRoles.find((r) => isFangGuRole(r))
  if (found) {
    return `@${localizeRoleName(found, lng)}`
  }
  return lng === 'en' ? '@Fang Gu' : '@方古'
}

/**
 * Build the concise bilingual log clause when Fang Gu kills and converts an Outsider:
 * - zh-CN: `A选择了B，B现在是邪恶阵营的@方古，A代替B死亡了`
 * - en: `A chose B; B is now Evil @Fang Gu; A died instead of B`
 */
export function buildFangGuJumpSnippet(input: {
  actorToken: string
  targetToken: string
  scriptRoles: readonly RoleDef[]
  note?: string
  actionPrefix?: string
  locale?: AppLocale
}): string {
  const lng = input.locale ?? getCurrentLocale()
  const actor = input.actorToken.trim()
  const prefix = actor ? (input.actionPrefix?.trim() ?? '') : ''
  const target = input.targetToken.trim() || '?'
  const note = input.note?.trim() ?? ''
  const fangGuMention = resolveFangGuRoleMention(input.scriptRoles, lng)

  if (lng === 'en') {
    const lead = [actor, prefix].filter(Boolean).join(' ')
    const head = lead ? `${lead} ` : ''
    const notePart = note ? ` (${note})` : ''
    return `${head}chose ${target}${notePart}; ${target} is now Evil ${fangGuMention}; ${actor} died instead of ${target}`
  }

  const notePart = note ? `（${note}）` : ''
  return `${actor}${prefix}选择了${target}${notePart}，${target}现在是邪恶阵营的${fangGuMention}，${actor}代替${target}死亡了`
}
