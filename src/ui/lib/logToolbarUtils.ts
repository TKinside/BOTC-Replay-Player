import type { GameEvent, Match, Phase } from '@/domain'
import { getCurrentLocale } from '@/i18n'
import {
  composeCustomTextLog,
  expandLogTextPlain,
  playerMentionToken,
  stripTextColorMarkup,
} from '@/lib/customTextCompose'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import {
  captureComposerSnapshot,
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
} from './eventComposerSnapshot'
import {
  INITIAL_COMPOSER_STATE,
  type RecordEventInput,
} from './recordComposerMachine'

export type PhaseAccentTone = 'setup' | 'night' | 'day'

/** Map phase kind to subtle header ribbon tone. */
export function resolvePhaseAccentTone(kind?: Phase['kind']): PhaseAccentTone {
  if (kind === 'night') return 'night'
  if (kind === 'day') return 'day'
  return 'setup'
}

/** Official BOTC execution majority vote threshold: ceil(alive / 2). */
export function computeMajorityVotes(aliveCount: number): number {
  if (aliveCount <= 0) return 0
  return Math.ceil(aliveCount / 2)
}

/** Check whether a log event matches optional player and/or keyword filter. */
export function matchesLogFilter(input: {
  event: GameEvent
  match: Match
  players: readonly EffectivePlayer[]
  query: string
  playerId: string | null
}): boolean {
  const { event, match, players, query, playerId } = input
  if (playerId) {
    const mention = playerMentionToken(playerId)
    const hasActor = event.actorPlayerIds?.includes(playerId) ?? false
    const hasTarget = event.targetPlayerIds?.includes(playerId) ?? false
    const hasMention = (event.text ?? '').includes(mention)
    if (!hasActor && !hasTarget && !hasMention) {
      return false
    }
  }

  const normalizedQuery = query.trim().toLowerCase()
  if (!normalizedQuery) return true

  const rawText = event.text ?? ''
  if (rawText.toLowerCase().includes(normalizedQuery)) return true
  const locale = getCurrentLocale()
  const expanded = expandLogTextPlain(
    rawText,
    {
      roles: match.script.roles,
      players,
    },
    locale,
  )
  if (expanded.toLowerCase().includes(normalizedQuery)) return true
  if (locale === 'en') {
    const expandedZh = expandLogTextPlain(
      rawText,
      {
        roles: match.script.roles,
        players,
      },
      'zh-CN',
    )
    return expandedZh.toLowerCase().includes(normalizedQuery)
  }
  return false
}

const LEADING_PUNCT_RE = /^[，。；：、,.!！?？]/
const ENDING_PUNCT_RE = /[。！？.!?]$/

/**
 * Build a full RecordEventInput for a quick private-chat log entry using
 * the existing `private-chat` phrasing and a restorable composerSnapshot.
 */
export function buildPrivateChatEventInput(input: {
  phaseId: string
  participantIds: readonly string[]
  content: string
  endWithPeriod?: boolean
  match: Match
  players: readonly EffectivePlayer[]
}): RecordEventInput | null {
  const validPlayerIds = new Set(input.players.map((p) => p.id))
  const uniqueIds: string[] = []
  for (const id of input.participantIds) {
    if (validPlayerIds.has(id) && !uniqueIds.includes(id)) {
      uniqueIds.push(id)
    }
  }
  if (uniqueIds.length < 2) return null

  const firstId = uniqueIds[0]!
  const restIds = uniqueIds.slice(1)

  const locale = getCurrentLocale()
  const isEn = locale === 'en'
  const trimmed = input.content.trim()
  const plainTrimmed = stripTextColorMarkup(trimmed)
  const body = trimmed
    ? LEADING_PUNCT_RE.test(plainTrimmed)
      ? trimmed
      : isEn
        ? `: ${trimmed}`
        : `：${trimmed}`
    : ''

  const composed = composeCustomTextLog(
    {
      actorName: playerMentionToken(firstId),
      actionId: 'private-chat',
      targetNames: restIds.map(playerMentionToken),
      text: body,
    },
    locale,
  ).trim()

  if (!composed) return null

  const endWithPeriod = input.endWithPeriod !== false
  const plainComposed = stripTextColorMarkup(composed)
  const finalText =
    endWithPeriod && !ENDING_PUNCT_RE.test(plainComposed)
      ? `${composed}${isEn ? '.' : '。'}`
      : composed

  const snapshot = captureComposerSnapshot({
    ...INITIAL_COMPOSER_STATE,
    session: { phaseId: input.phaseId, mode: 'custom' },
    actorIds: [firstId],
    actionId: 'private-chat',
    targetIds: restIds,
    text: body,
    endWithPeriod,
  })

  return {
    typeId: 'announce',
    phaseId: input.phaseId,
    text: finalText,
    actorPlayerIds: [firstId],
    targetPlayerIds: restIds,
    payload: snapshot
      ? { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: snapshot }
      : undefined,
  }
}
