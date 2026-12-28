import {
  formatPhaseLabel,
  type Match,
  type Phase,
  type Player,
  type RoleDef,
  type SavedCustomScript,
  type ScriptSnapshot,
  type StatusPatch,
} from '@/domain'
import { parseGrimoireStateJsonText } from '@/adapters/script'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { computeRoleTruthHint, type AbilityTruthHint } from '@/lib/abilityTruthHelper'
import { readRoleAbilityText, resolveSeatRoles } from '@/lib/cognitiveOverride'
import { resolveCuratedRoleSpec } from '@/lib/curatedRoleSuggestions'
import { playerMentionToken } from '@/lib/customTextCompose'
import {
  computeTableNightOrderRanks,
  resolveRoleNightOrderForScript,
} from '@/lib/nightOrder'
import {
  customStatusKey,
  deriveLivePlayerStatuses,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import {
  inferMechanicsFromAbilityText,
  lookupWikiRole,
} from '@/lib/wikiRoleIndex'
import type {
  BridgeMissingInfoCard,
  BridgePendingCard,
  BridgePhaseToggleResult,
  BridgeReminderToken,
  BridgeSnapshotTranslation,
  GrimoireBridgeExecutionMarkedEvent,
  GrimoireBridgePhaseToggleEvent,
  GrimoireBridgeSeatStateDiffEvent,
  GrimoireBridgeSnapshotEvent,
  GrimoireBridgeVoteRecordedEvent,
  LiveBridgeEventInput,
} from './types'

const POISON_REMINDER_RE = /中毒|投毒|下毒|毒|poison/i
const DRUNK_REMINDER_RE = /醉酒|灌醉|醉|drunk/i
const MAD_REMINDER_RE = /疯狂|致疯|疯|mad/i
const PROTECT_REMINDER_RE = /保护|受保护|安全|免死|protect|safe/i
const DEATH_ONLY_REMINDER_RE = /^(?:dead|死亡)$/i
const INFO_ABILITY_RE = /得知|了解|知道|获知|\blearn\b|\bknow\b/i

function cleanRoleIdSimple(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchPlayerByNameOrSeat(
  rawName: string,
  players: readonly Player[],
): Player | undefined {
  const trimmed = rawName.trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()

  const exact = players.find((p) => p.name.trim().toLowerCase() === lower)
  if (exact) return exact

  // Strip optional leading seat prefix like "1.Alice" or "1号 Alice"
  const stripped = trimmed.replace(/^\d{1,2}\s*(?:号|[.、:：])\s*/, '').trim()
  if (stripped && stripped.toLowerCase() !== lower) {
    const byStripped = players.find(
      (p) => p.name.trim().toLowerCase() === stripped.toLowerCase(),
    )
    if (byStripped) return byStripped
  }

  // Seat-only label like "3" or "3号"
  const seatOnly = trimmed.match(/^(\d{1,2})\s*号?$/)
  if (seatOnly?.[1]) {
    const num = Number(seatOnly[1])
    if (Number.isInteger(num) && num >= 1 && num <= players.length) {
      return players.find((p) => p.seatIndex === num - 1)
    }
  }

  return undefined
}

function resolveRoleLabel(
  roleId: string,
  scriptRoles: readonly RoleDef[],
  locale: AppLocale,
): string {
  const clean = cleanRoleIdSimple(roleId)
  const hit =
    scriptRoles.find((r) => r.id === roleId) ??
    scriptRoles.find((r) => cleanRoleIdSimple(r.id) === clean)
  if (hit) return localizeRoleName(hit, locale)
  const wiki = lookupWikiRole({ id: roleId, name: roleId }, locale)
  if (wiki) return wiki.name
  return roleId
}

/**
 * Parse a live Grimoire `snapshot` event into opening setup & script info
 * by reusing `parseGrimoireStateJsonText` from `@/adapters/script`.
 */
export function translateBridgeSnapshot(
  event: GrimoireBridgeSnapshotEvent,
  options: {
    currentScript: ScriptSnapshot
    savedScripts?: readonly SavedCustomScript[]
    locale?: AppLocale
  },
): BridgeSnapshotTranslation {
  const parsed = parseGrimoireStateJsonText(event.grimoireJson, {
    currentScript: options.currentScript,
    savedScripts: options.savedScripts ?? [],
    locale: options.locale,
  })
  if (!parsed.ok) {
    return {
      ok: false,
      errorCode: parsed.errorCode,
      message: parsed.message,
    }
  }
  const initialPhaseKind = event.isNight ? 'night' : 'day'
  return {
    ok: true,
    scriptSnapshot: parsed.scriptSnapshot,
    scriptChanged: parsed.scriptChanged,
    scriptSourceLabel: parsed.scriptSourceLabel,
    seats: parsed.seats,
    demonBluffRoleIds: parsed.demonBluffRoleIds,
    cognitiveOverrideCount: parsed.cognitiveOverrideCount,
    ignoredMidGameFlagsCount: parsed.ignoredMidGameFlagsCount,
    warnings: parsed.warnings,
    ...(parsed.autoAssembledScript !== undefined
      ? { autoAssembledScript: parsed.autoAssembledScript }
      : {}),
    ...(parsed.unresolvedRoleCount !== undefined
      ? { unresolvedRoleCount: parsed.unresolvedRoleCount }
      : {}),
    isNight: event.isNight,
    ...(event.roomLabel ? { roomLabel: event.roomLabel } : {}),
    initialPhaseKind,
    initialPhaseIndex: 1,
    initialPhaseShortLabel: event.isNight ? 'N1' : 'D1',
    seq: event.seq,
    occurredAt: event.occurredAt,
  }
}

/**
 * Compute the next phase kind, index, and compact label (`N1`, `D1`, `N2`, ...)
 * when Grimoire toggles between Night and Day.
 */
export function translateBridgePhaseToggle(
  event: GrimoireBridgePhaseToggleEvent,
  phases: readonly Phase[],
  locale?: AppLocale,
): BridgePhaseToggleResult {
  const targetKind: 'night' | 'day' = event.isNight ? 'night' : 'day'
  const lastActive = [...phases]
    .reverse()
    .find((p) => p.kind === 'night' || p.kind === 'day' || p.kind === 'setup')

  if (!lastActive || lastActive.kind === 'setup') {
    const index = 1
    return {
      changed: true,
      kind: targetKind,
      index,
      shortLabel: `${targetKind === 'night' ? 'N' : 'D'}${index}`,
      label: formatPhaseLabel(targetKind, index, locale),
    }
  }

  if (lastActive.kind === targetKind) {
    return {
      changed: false,
      kind: targetKind,
      index: lastActive.index,
      shortLabel: `${targetKind === 'night' ? 'N' : 'D'}${lastActive.index}`,
      label: lastActive.label ?? formatPhaseLabel(targetKind, lastActive.index, locale),
      existingPhaseId: lastActive.id,
    }
  }

  const nextIndex =
    lastActive.kind === 'night' && targetKind === 'day'
      ? lastActive.index
      : lastActive.index + 1

  return {
    changed: true,
    kind: targetKind,
    index: nextIndex,
    shortLabel: `${targetKind === 'night' ? 'N' : 'D'}${nextIndex}`,
    label: formatPhaseLabel(targetKind, nextIndex, locale),
  }
}

/**
 * Translate a Grimoire `vote_recorded` event into a standard bilingual
 * `LiveBridgeEventInput` with `voteRecords` metadata compatible with `abilityTruthHelper`.
 */
export function translateBridgeVoteEvent(
  event: GrimoireBridgeVoteRecordedEvent,
  context: {
    players: readonly Player[]
    locale?: AppLocale
  },
): LiveBridgeEventInput {
  const locale = context.locale ?? getCurrentLocale()
  const isEn = locale === 'en'

  const nominatorPlayer = matchPlayerByNameOrSeat(event.nominator, context.players)
  const nomineePlayer = matchPlayerByNameOrSeat(event.nominee, context.players)

  const nominatorToken = nominatorPlayer
    ? playerMentionToken(nominatorPlayer.id)
    : event.nominator.trim()
  const nomineeToken = nomineePlayer
    ? playerMentionToken(nomineePlayer.id)
    : event.nominee.trim()

  const voterIds: string[] = []
  const voterTokens: string[] = []
  const seenVoterIds = new Set<string>()
  for (const rawVoter of event.votedPlayers) {
    const trimmed = rawVoter.trim()
    if (!trimmed) continue
    const vp = matchPlayerByNameOrSeat(trimmed, context.players)
    if (vp) {
      if (!seenVoterIds.has(vp.id)) {
        seenVoterIds.add(vp.id)
        voterIds.push(vp.id)
      }
      voterTokens.push(playerMentionToken(vp.id))
    } else {
      voterTokens.push(trimmed)
    }
  }

  const isExile = event.type === '流放'
  const isClosed = event.mode === '闭眼'
  const passed = event.votes >= event.majority

  let text: string
  if (isEn) {
    const modeLabel = isClosed ? 'closed-eyes' : 'open-eyes'
    const voteUnit = event.votes === 1 ? 'vote' : 'votes'
    const voterClause =
      voterTokens.length > 0 ? `, voters: ${voterTokens.join(', ')}` : ''
    const detail = `(${event.votes}/${event.majority} ${voteUnit}, ${modeLabel}${voterClause})`
    text = isExile
      ? `${nominatorToken} called for exile on ${nomineeToken} ${detail}.`
      : `${nominatorToken} nominated ${nomineeToken} ${detail}.`
  } else {
    const voterClause =
      voterTokens.length > 0 ? `，投票：${voterTokens.join('、')}` : ''
    const detail = `（${event.votes}票/${event.majority}票，${event.mode}${voterClause}）`
    text = isExile
      ? `${nominatorToken}发起流放${nomineeToken}${detail}。`
      : `${nominatorToken}提名了${nomineeToken}${detail}。`
  }

  return {
    typeId: 'nomination',
    text,
    ...(nominatorPlayer ? { actorPlayerIds: [nominatorPlayer.id] } : {}),
    ...(nomineePlayer ? { targetPlayerIds: [nomineePlayer.id] } : {}),
    payload: {
      logIcons: ['nominate-execute'],
      voteRecords: [
        {
          voterIds,
          ...(nomineePlayer ? { nomineeId: nomineePlayer.id } : {}),
          votes: event.votes,
          majority: event.majority,
          voteType: event.type,
          voteMode: event.mode,
          passed,
          hiddenInText: false,
        },
      ],
      liveBridge: {
        kind: 'vote_recorded',
        seq: event.seq,
        type: event.type,
        mode: event.mode,
        votes: event.votes,
        majority: event.majority,
        passed,
        ...(event.timestamp ? { timestamp: event.timestamp } : {}),
      },
    },
    sourceSeqs: [event.seq],
    occurredAt: event.occurredAt,
  }
}

type ReminderKind = 'poisoned' | 'drunk' | 'mad' | 'protected' | 'custom'

function classifyReminderToken(token: BridgeReminderToken): {
  kind: ReminderKind
  label: string
} {
  const probe = `${token.name} ${token.role}`.trim()
  if (POISON_REMINDER_RE.test(token.name) || (cleanRoleIdSimple(token.role) === 'poisoner' && /毒|poison/i.test(probe))) {
    return { kind: 'poisoned', label: token.name.trim() || '中毒' }
  }
  if (DRUNK_REMINDER_RE.test(token.name)) {
    return { kind: 'drunk', label: token.name.trim() || '醉酒' }
  }
  if (MAD_REMINDER_RE.test(token.name)) {
    return { kind: 'mad', label: token.name.trim() || '疯狂' }
  }
  if (PROTECT_REMINDER_RE.test(token.name)) {
    return { kind: 'protected', label: token.name.trim() || '受保护' }
  }
  return { kind: 'custom', label: token.name.trim() || token.role.trim() || '标记' }
}

function buildReminderSourceSuffix(
  token: BridgeReminderToken,
  scriptRoles: readonly RoleDef[],
  locale: AppLocale,
): string {
  const cleanRole = cleanRoleIdSimple(token.role)
  if (!cleanRole || cleanRole === 'custom' || cleanRole === 'st') return ''
  const roleLabel = resolveRoleLabel(token.role, scriptRoles, locale)
  if (!roleLabel) return ''
  return locale === 'en' ? ` (${roleLabel})` : `（${roleLabel}）`
}

/**
 * Translate a `seat_state_diff` (or `execution_marked`) event into one or more
 * `LiveBridgeEventInput` entries with aligned `statusApply` patches.
 */
export function translateBridgeSeatDiff(
  event: GrimoireBridgeSeatStateDiffEvent | GrimoireBridgeExecutionMarkedEvent,
  context: {
    match: Match
    locale?: AppLocale
  },
): LiveBridgeEventInput[] {
  const locale = context.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const players = context.match.players
  const scriptRoles = context.match.script.roles

  const matchedPlayer =
    players.find((p) => p.seatIndex === event.seatIndex) ??
    (event.playerName ? matchPlayerByNameOrSeat(event.playerName, players) : undefined)

  const fallbackName =
    event.playerName?.trim() ||
    (isEn ? `Seat ${event.seatIndex + 1}` : `${event.seatIndex + 1}号玩家`)
  const targetToken = matchedPlayer
    ? playerMentionToken(matchedPlayer.id)
    : fallbackName
  const targetIds = matchedPlayer ? [matchedPlayer.id] : undefined

  if (event.kind === 'execution_marked') {
    const statusApply: StatusPatch[] | undefined = matchedPlayer
      ? [{ playerId: matchedPlayer.id, statusId: 'dead', op: 'add' }]
      : undefined
    return [
      {
        typeId: 'execution',
        text: isEn ? `${targetToken} was executed.` : `${targetToken}被处决了。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(statusApply ? { statusApply } : {}),
        payload: {
          liveBridge: {
            kind: 'execution_marked',
            seq: event.seq,
            seatIndex: event.seatIndex,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      },
    ]
  }

  const out: LiveBridgeEventInput[] = []

  // 1. Role change
  if (event.roleId !== undefined && event.roleId !== event.prevRoleId) {
    const nextRoleLabel = resolveRoleLabel(event.roleId, scriptRoles, locale)
    out.push({
      typeId: 'ability',
      text: isEn
        ? `${targetToken} is now ${nextRoleLabel}.`
        : `${targetToken}现在是${nextRoleLabel}。`,
      ...(targetIds ? { targetPlayerIds: targetIds } : {}),
      payload: {
        liveBridge: {
          kind: 'seat_state_diff',
          field: 'roleId',
          seq: event.seq,
          seatIndex: event.seatIndex,
          roleId: event.roleId,
          ...(event.prevRoleId !== undefined ? { prevRoleId: event.prevRoleId } : {}),
        },
      },
      sourceSeqs: [event.seq],
      occurredAt: event.occurredAt,
    })
  }

  // 2. Life state transition (`isDead`)
  if (event.isDead !== undefined && event.isDead !== event.prevIsDead) {
    if (event.isDead) {
      const statusApply: StatusPatch[] | undefined = matchedPlayer
        ? [{ playerId: matchedPlayer.id, statusId: 'dead', op: 'add' }]
        : undefined
      out.push({
        typeId: 'death',
        text: isEn ? `${targetToken} died.` : `${targetToken}死亡了。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(statusApply ? { statusApply } : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'isDead',
            seq: event.seq,
            seatIndex: event.seatIndex,
            isDead: true,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else {
      const statusApply: StatusPatch[] | undefined = matchedPlayer
        ? [{ playerId: matchedPlayer.id, statusId: 'alive', op: 'add' }]
        : undefined
      out.push({
        typeId: 'revive',
        text: isEn ? `${targetToken} was revived.` : `${targetToken}复活了。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(statusApply ? { statusApply } : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'isDead',
            seq: event.seq,
            seatIndex: event.seatIndex,
            isDead: false,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    }
  }

  // 3. Added reminders
  for (const token of event.addedReminders ?? []) {
    if (event.isDead === true && DEATH_ONLY_REMINDER_RE.test(token.name.trim())) {
      continue
    }
    const { kind, label } = classifyReminderToken(token)
    const sourceSuffix = buildReminderSourceSuffix(token, scriptRoles, locale)

    if (kind === 'poisoned') {
      out.push({
        typeId: 'poison',
        text: isEn
          ? `${targetToken} became poisoned${sourceSuffix}.`
          : `${targetToken}中毒了${sourceSuffix}。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                { playerId: matchedPlayer.id, statusId: 'poisoned', op: 'add' },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'addedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else if (kind === 'drunk') {
      out.push({
        typeId: 'drunk',
        text: isEn
          ? `${targetToken} became drunk${sourceSuffix}.`
          : `${targetToken}醉酒了${sourceSuffix}。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                { playerId: matchedPlayer.id, statusId: 'drunk', op: 'add' },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'addedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else if (kind === 'mad') {
      out.push({
        typeId: 'mad',
        text: isEn
          ? `${targetToken} became mad${sourceSuffix}.`
          : `${targetToken}陷入疯狂${sourceSuffix}。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                { playerId: matchedPlayer.id, statusId: 'mad', op: 'add' },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'addedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else if (kind === 'protected') {
      const customLabel = isEn && label === '受保护' ? 'Protected' : label
      out.push({
        typeId: 'ability',
        text: isEn
          ? `${targetToken} is protected${sourceSuffix}.`
          : `${targetToken}获得保护标记「${label}」${sourceSuffix}。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                {
                  playerId: matchedPlayer.id,
                  statusId: customStatusKey(customLabel),
                  op: 'add',
                },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'addedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else {
      out.push({
        typeId: 'custom',
        text: isEn
          ? `${targetToken} received reminder "${label}"${sourceSuffix}.`
          : `${targetToken}获得标记「${label}」${sourceSuffix}。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                {
                  playerId: matchedPlayer.id,
                  statusId: customStatusKey(label),
                  op: 'add',
                },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'addedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    }
  }

  // 4. Removed reminders
  for (const token of event.removedReminders ?? []) {
    const { kind, label } = classifyReminderToken(token)

    if (kind === 'poisoned') {
      out.push({
        typeId: 'poison',
        text: isEn
          ? `${targetToken} is no longer poisoned.`
          : `${targetToken}解除中毒。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                {
                  playerId: matchedPlayer.id,
                  statusId: 'poisoned',
                  op: 'remove',
                },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'removedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else if (kind === 'drunk') {
      out.push({
        typeId: 'drunk',
        text: isEn
          ? `${targetToken} is no longer drunk.`
          : `${targetToken}恢复清醒。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                {
                  playerId: matchedPlayer.id,
                  statusId: 'drunk',
                  op: 'remove',
                },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'removedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else if (kind === 'mad') {
      out.push({
        typeId: 'mad',
        text: isEn
          ? `${targetToken} is no longer mad.`
          : `${targetToken}不再疯狂。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                {
                  playerId: matchedPlayer.id,
                  statusId: 'mad',
                  op: 'remove',
                },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'removedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    } else {
      const customLabel =
        kind === 'protected' && isEn && label === '受保护' ? 'Protected' : label
      out.push({
        typeId: 'custom',
        text: isEn
          ? `${targetToken} lost reminder "${customLabel}".`
          : `${targetToken}移除了标记「${label}」。`,
        ...(targetIds ? { targetPlayerIds: targetIds } : {}),
        ...(matchedPlayer
          ? {
              statusApply: [
                {
                  playerId: matchedPlayer.id,
                  statusId: customStatusKey(customLabel),
                  op: 'remove',
                },
              ],
            }
          : {}),
        payload: {
          liveBridge: {
            kind: 'seat_state_diff',
            field: 'removedReminders',
            seq: event.seq,
            reminder: token,
          },
        },
        sourceSeqs: [event.seq],
        occurredAt: event.occurredAt,
      })
    }
  }

  return out
}

function isInfoRole(role: RoleDef, truthHint: AbilityTruthHint | null): boolean {
  if (truthHint !== null) return true
  const wiki = lookupWikiRole(role, 'zh-CN')
  if (wiki?.infoSubtypes && wiki.infoSubtypes.length > 0) return true
  if (wiki?.categories?.includes('获取信息')) return true
  const ability = readRoleAbilityText(role) || wiki?.ability || ''
  return INFO_ABILITY_RE.test(ability)
}

function buildMissingInfoSuggestedText(
  player: EffectivePlayer,
  truthHint: AbilityTruthHint | null,
  scriptRoles: readonly RoleDef[],
  allPlayers: readonly EffectivePlayer[],
  locale: AppLocale,
): string {
  const isEn = locale === 'en'
  const actorToken = playerMentionToken(player.id)
  const prefill = truthHint?.prefill
  if (prefill?.kind === 'number') {
    const suffix = prefill.suffix ? (isEn ? ` ${prefill.suffix}` : prefill.suffix) : ''
    return isEn
      ? `${actorToken} learned: ${prefill.value}${suffix}.`
      : `${actorToken}得知了：${prefill.value}${suffix}。`
  }
  if (prefill?.kind === 'yes-no') {
    const ans = isEn
      ? prefill.yesNo === 'yes'
        ? 'Yes'
        : 'No'
      : prefill.yesNo === 'yes'
        ? '是'
        : '否'
    return isEn ? `${actorToken} learned: ${ans}.` : `${actorToken}得知了：${ans}。`
  }
  if (prefill?.kind === 'player-and-role') {
    const tp = allPlayers.find((p) => p.id === prefill.playerId)
    const rLabel = resolveRoleLabel(prefill.roleId, scriptRoles, locale)
    const tToken = tp ? playerMentionToken(tp.id) : prefill.playerId
    return isEn
      ? `${actorToken} learned ${tToken} is ${rLabel}.`
      : `${actorToken}得知了${tToken}是${rLabel}。`
  }
  if (prefill?.kind === 'alignment') {
    const alignLabel = isEn
      ? prefill.alignment === 'good'
        ? 'Good'
        : 'Evil'
      : prefill.alignment === 'good'
        ? '善良'
        : '邪恶'
    return isEn
      ? `${actorToken} learned: ${alignLabel}.`
      : `${actorToken}得知了：${alignLabel}。`
  }
  return isEn ? `${actorToken} learned: ` : `${actorToken}得知了：`
}

/**
 * Detect active night info roles in the current night phase that have neither
 * a logged event nor a pending chat card yet, enriched with `computeRoleTruthHint`.
 */
export function detectMissingNightInfoCards(context: {
  match: Match
  phase: Phase
  players?: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  pendingCards?: readonly BridgePendingCard[]
  locale?: AppLocale
}): BridgeMissingInfoCard[] {
  const { match, phase } = context
  if (phase.kind !== 'night') return []

  const locale = context.locale ?? getCurrentLocale()
  const players = context.players ?? derivePlayerTimeline(match).latestPlayers
  const liveStatusSync =
    context.liveStatusSync ?? deriveLivePlayerStatuses(match)
  const nightOrder = computeTableNightOrderRanks(
    players,
    match.script.roles,
    match.script.meta,
  )
  const isFirstNight = phase.index <= 1

  const coveredPlayerIds = new Set<string>()
  for (const card of context.pendingCards ?? []) {
    if (card.phaseId !== phase.id) continue
    if (card.matchedPlayerId) coveredPlayerIds.add(card.matchedPlayerId)
    coveredPlayerIds.add(card.playerId)
  }

  const passiveTypes = new Set(['nomination', 'execution', 'death', 'revive'])
  for (const ev of match.events) {
    if (ev.phaseId !== phase.id) continue
    if (passiveTypes.has(ev.typeId)) continue
    for (const actorId of ev.actorPlayerIds ?? []) {
      coveredPlayerIds.add(actorId)
    }
    if (ev.text) {
      for (const p of players) {
        if (ev.text.startsWith(playerMentionToken(p.id))) {
          coveredPlayerIds.add(p.id)
        }
      }
    }
  }

  const cards: BridgeMissingInfoCard[] = []
  for (const player of players) {
    if (coveredPlayerIds.has(player.id)) continue

    const { mainRole } = resolveSeatRoles(player, match.script.roles, locale)
    if (!mainRole) continue

    const isDead = Boolean(liveStatusSync.byPlayerId.get(player.id)?.dead)
    const wiki = lookupWikiRole(mainRole, 'zh-CN')
    const abilityText = readRoleAbilityText(mainRole) || wiki?.ability || ''
    const curated = resolveCuratedRoleSpec(mainRole, wiki?.id, abilityText)
    const mechanics =
      curated?.mechanics ??
      wiki?.mechanics ??
      inferMechanicsFromAbilityText(abilityText)
    const worksWhileDead =
      mechanics.worksWhileDead || Boolean(wiki?.categories?.includes('死后能力保留'))

    if (isDead && !worksWhileDead) continue

    const rankEntry = nightOrder.byPlayerId.get(player.id)
    const nightRank = isFirstNight
      ? rankEntry?.firstNightRank
      : rankEntry?.otherNightRank
    const resolvedOrder = resolveRoleNightOrderForScript(
      mainRole,
      match.script.meta,
    )
    const wakesTonight =
      nightRank !== undefined ||
      (isFirstNight
        ? resolvedOrder.firstNight !== undefined ||
          mechanics.timing.includes('first-night') ||
          mechanics.timing.includes('every-night')
        : resolvedOrder.otherNight !== undefined ||
          mechanics.timing.includes('other-nights') ||
          mechanics.timing.includes('every-night'))

    if (!wakesTonight) continue

    const truthHint = computeRoleTruthHint(
      {
        match,
        phase,
        actorPlayer: player,
        actorRole: mainRole,
        allPlayers: players,
        liveStatusSync,
        locale,
      },
      locale,
    )

    if (!isInfoRole(mainRole, truthHint)) continue

    cards.push({
      id: `missing:${phase.id}:${player.id}`,
      phaseId: phase.id,
      playerId: player.id,
      seatIndex: player.seatIndex,
      playerName: player.name,
      roleId: mainRole.id,
      roleName: localizeRoleName(mainRole, locale),
      ...(player.cognitiveOverrideRoleId
        ? { cognitiveOverrideRoleId: player.cognitiveOverrideRoleId }
        : {}),
      ...(nightRank !== undefined ? { nightRank } : {}),
      truthHint,
      suggestedText: buildMissingInfoSuggestedText(
        player,
        truthHint,
        match.script.roles,
        players,
        locale,
      ),
    })
  }

  cards.sort(
    (a, b) =>
      (a.nightRank ?? 9999) - (b.nightRank ?? 9999) ||
      a.seatIndex - b.seatIndex,
  )
  return cards
}
