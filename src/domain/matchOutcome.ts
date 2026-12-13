import type { GameEvent, Match } from './types'

export type MatchOutcomeKind = 'good' | 'evil' | 'draw' | 'custom' | 'ended'

export interface DerivedMatchOutcome {
  winner: 'good' | 'evil' | 'other'
  kind: MatchOutcomeKind
  /** Custom winning faction label when `kind === 'custom'` (e.g. `教派阵营`). */
  customLabel?: string
  /** Stored in `Match['outcome'].note` for persistence compatibility. */
  note?: string
  /** Event ID that produced this outcome when derived from the event log. */
  eventId?: string
}

const COLOR_TAG_RE = /\[#[0-9a-fA-F]{6}\|([^\]]+)\]/g
const HYPOTHETICAL_PREFIX_RE =
  /^(?:如果|若|倘若|假如|假设|只要|否则|除非|当.+时|if\b|unless\b|suppose\b|assuming\b|otherwise\b|whenever\b)/iu
const NEGATION_BEFORE_SUBJECT_RE =
  /(?:不是|并非|而非|阻止|防止|未能让|无法让|没有让|不会让|不可能让|避免)\s*$|(?:\b(?:not|neither|nor|instead of|rather than|prevent(?:ed|ing)?|stop(?:ped|ping)?|cannot|can't|won't|wouldn't|didn't|did not|does not)\b)\s*$/iu
const DRAW_RE =
  /(?:^|[，,：:\s])(?:(?:说书人)?宣布[：:\s]*)?(?:游戏结束[，,：:\s]*)?(?:本局|游戏|双方)?(?:游戏)?平局(?:$|[，,。！!\s])|\b(?:the\s+)?(?:game|match)\s+(?:ends?\s+in\s+(?:a\s+)?)?draw\b|\ba\s+draw\b|^\s*(?:announced?:?\s*)?draw\s*[.。!]?\s*$/iu
const DRAW_NEGATION_RE =
  /(?:并非|不是|非|没有|未能|无法|不再)平局|\b(?:not|no|never|neither)\s+(?:a\s+)?draw\b/iu
const TERMINATED_RE =
  /(?:^|[，,：:\s])(?:(?:说书人)?宣布[：:\s]*)?(?:游戏|本局)(?:提前)?终止(?:$|[，,。！!\s])|\b(?:game|match)\s+(?:was\s+|is\s+)?(?:terminated|aborted|cancelled|canceled)\b/iu
const GOOD_WIN_RE =
  /(善良阵营|善良方|好人阵营|好人方|善良|好人)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出|胜(?=$|[，,。！!\s]))|\b(good(?:\s+team)?|town)\s+(?:wins?|won|is\s+victorious|victorious)\b/iu
const EVIL_WIN_RE =
  /(邪恶阵营|邪恶方|坏人阵营|坏人方|邪恶|坏人)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出|胜(?=$|[，,。！!\s]))|\b(evil(?:\s+team)?)\s+(?:wins?|won|is\s+victorious|victorious)\b/iu
const ANNOUNCED_CUSTOM_WIN_RE =
  /(?:游戏结束[，,：:\s]*|宣布[：:\s]*)([^\s，,。！!：:；;]{1,20}?)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出)|(?:game\s+over[,:\s]+|announced?[,:\s]+)?([A-Za-z][A-Za-z0-9 '&-]{1,24}?)\s+(?:wins?|won)\b/iu
const STANDALONE_CUSTOM_FACTION_WIN_RE =
  /([^\s，,。！!：:；;]{1,14}阵营)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出)|\b([A-Za-z][A-Za-z0-9 '&-]{1,20}?\s+(?:team|faction|cult))\s+(?:wins?|won)\b/iu
const BARE_GAME_END_RE =
  /^(?:(?:说书人)?宣布[：:\s]*)?(?:游戏结束|本局结束|对局结束)[.。!]?\s*$|^(?:storyteller\s+announced?:?\s*)?(?:game\s+(?:ended|over)|match\s+ended)[.。!]?\s*$/iu
const CUSTOM_LABEL_NEGATION_RE =
  /(?:无法|不能|未能|没有|并未|不会|不再|不得|并非|不是|而非|无人|没人|任何|对方|你的|他的|她的|其|本|该|自己)|\b(?:no\s+one|nobody|neither|not|never|cannot|can't|won't|didn't|did\s+not|does\s+not|doesn't|would\s+not|wouldn't|unable\s+to)\b/iu
const CUSTOM_LABEL_PREFIX_RE =
  /^(?:说书人宣布|说书人宣告|宣布|宣告|最终由|最终|本局由|本局|由|使|令|让|storyteller\s+announced?:?|announced?:?|game\s+over[,:\s]*|the\s+)+/iu

function stripColorMarkup(text: string): string {
  if (!text || !text.includes('[#')) return text
  return text.replace(COLOR_TAG_RE, (_m, body: string) => body)
}

function isNegatedBeforeMatch(segment: string, matchIndex: number): boolean {
  const prefix = segment.slice(0, matchIndex)
  return NEGATION_BEFORE_SUBJECT_RE.test(prefix)
}

function sanitizeCustomWinnerLabel(raw: string): string | null {
  let label = raw.trim().replace(CUSTOM_LABEL_PREFIX_RE, '').trim()
  // Reject raw player mention IDs (`@#player-...`) or empty strings.
  if (!label || label.includes('@#')) return null
  // Strip optional leading `@`, `#`, or legacy `&` mention sigil when a user typed `@无神论者`.
  label = label.replace(/^[@#&]+/, '').trim()
  if (!label || label.length > 16) return null
  if (CUSTOM_LABEL_NEGATION_RE.test(label)) return null
  return label
}

function parseVictoryFromSubClause(
  segment: string,
): Omit<DerivedMatchOutcome, 'eventId'> | null {
  const trimmed = segment.trim()
  if (!trimmed) return null

  if (DRAW_RE.test(trimmed) && !DRAW_NEGATION_RE.test(trimmed)) {
    return { winner: 'other', kind: 'draw', note: '平局' }
  }

  if (TERMINATED_RE.test(trimmed) && !/(?:并未|没有|未|不会)终止|\b(?:not|never)\s+(?:terminated|aborted|cancelled|canceled)\b/iu.test(trimmed)) {
    return { winner: 'other', kind: 'ended', note: '已终止' }
  }

  // Check good/evil faction victory. If both appear in the same sub-clause, take the non-negated one (or latest).
  const goodMatch = GOOD_WIN_RE.exec(trimmed)
  const goodValid =
    goodMatch !== null && !isNegatedBeforeMatch(trimmed, goodMatch.index)
  const evilMatch = EVIL_WIN_RE.exec(trimmed)
  const evilValid =
    evilMatch !== null && !isNegatedBeforeMatch(trimmed, evilMatch.index)

  if (goodValid && evilValid) {
    return goodMatch.index >= evilMatch.index
      ? { winner: 'good', kind: 'good' }
      : { winner: 'evil', kind: 'evil' }
  }
  if (goodValid) {
    return { winner: 'good', kind: 'good' }
  }
  if (evilValid) {
    return { winner: 'evil', kind: 'evil' }
  }

  const announcedCustom = ANNOUNCED_CUSTOM_WIN_RE.exec(trimmed)
  if (announcedCustom && !isNegatedBeforeMatch(trimmed, announcedCustom.index)) {
    const label = sanitizeCustomWinnerLabel(
      announcedCustom[1] ?? announcedCustom[2] ?? '',
    )
    if (label) {
      return {
        winner: 'other',
        kind: 'custom',
        customLabel: label,
        note: label,
      }
    }
  }

  const standaloneCustom = STANDALONE_CUSTOM_FACTION_WIN_RE.exec(trimmed)
  if (
    standaloneCustom &&
    !isNegatedBeforeMatch(trimmed, standaloneCustom.index)
  ) {
    const label = sanitizeCustomWinnerLabel(
      standaloneCustom[1] ?? standaloneCustom[2] ?? '',
    )
    if (label) {
      return {
        winner: 'other',
        kind: 'custom',
        customLabel: label,
        note: label,
      }
    }
  }

  return null
}

/**
 * Parse a match outcome (good/evil/custom/draw/ended) from a single event's text.
 * Pure function — ignores inline color tags and guards against hypothetical/negated clauses.
 */
export function parseVictoryOutcomeFromText(
  rawText: string | undefined,
): Omit<DerivedMatchOutcome, 'eventId'> | null {
  if (!rawText) return null
  const plain = stripColorMarkup(rawText).trim()
  if (!plain) return null

  const sentences = plain
    .split(/[\n。！？!?;；]+/u)
    .map((s) => s.trim())
    .filter(Boolean)

  let latest: Omit<DerivedMatchOutcome, 'eventId'> | null = null

  for (const sentence of sentences) {
    const hasExplicitAnnouncement =
      /(?:游戏结束|宣布|\bgame\s+over\b|\bannounced?\b)/iu.test(sentence)
    if (HYPOTHETICAL_PREFIX_RE.test(sentence) && !hasExplicitAnnouncement) {
      continue
    }

    // Inspect comma-separated sub-clauses first so `宣布善良阵营获胜，而非邪恶阵营` keeps the positive winner,
    // then fall back to the full sentence so `游戏结束，第三方获胜` retains the `游戏结束，` context.
    const subClauses = sentence
      .split(/[，,]+/u)
      .map((c) => c.trim())
      .filter(Boolean)

    let sentenceResult: Omit<DerivedMatchOutcome, 'eventId'> | null = null
    if (subClauses.length > 1) {
      for (const sub of subClauses) {
        const hit = parseVictoryFromSubClause(sub)
        if (hit) sentenceResult = hit
      }
      if (!sentenceResult) {
        sentenceResult = parseVictoryFromSubClause(sentence)
      }
    } else {
      sentenceResult = parseVictoryFromSubClause(sentence)
    }

    if (!sentenceResult && BARE_GAME_END_RE.test(sentence)) {
      sentenceResult = { winner: 'other', kind: 'ended', note: '已结束' }
    }

    if (sentenceResult) {
      latest = sentenceResult
    }
  }

  return latest
}

/** Order events chronologically by `match.phases` order, preserving intra-phase order. */
function orderEventsByPhase(
  match: Pick<Match, 'phases' | 'events'>,
): GameEvent[] {
  if (match.events.length <= 1) return [...match.events]
  const ordered: GameEvent[] = []
  const seen = new Set<string>()
  for (const phase of match.phases) {
    for (const evt of match.events) {
      if (evt.phaseId === phase.id) {
        ordered.push(evt)
        seen.add(evt.id)
      }
    }
  }
  for (const evt of match.events) {
    if (!seen.has(evt.id)) ordered.push(evt)
  }
  return ordered
}

/**
 * Derive the effective match outcome from log events (latest victory announcement wins).
 */
export function deriveMatchOutcomeFromEvents(
  match: Pick<Match, 'phases' | 'events'>,
): DerivedMatchOutcome | null {
  const ordered = orderEventsByPhase(match)
  let latest: DerivedMatchOutcome | null = null
  for (const evt of ordered) {
    const parsed = parseVictoryOutcomeFromText(evt.text)
    if (parsed) {
      latest = { ...parsed, eventId: evt.id }
    }
  }
  return latest
}

export const OUTCOME_SOURCE_META_KEY = 'outcomeSource'

/**
 * Derive a `DerivedMatchOutcome` from a persisted `match.outcome` value.
 */
function derivedFromStoredOutcome(
  stored: Match['outcome'] | undefined,
): DerivedMatchOutcome | null {
  if (!stored || stored.winner === 'unset') return null
  if (stored.winner === 'good') {
    return { winner: 'good', kind: 'good', note: stored.note }
  }
  if (stored.winner === 'evil') {
    return { winner: 'evil', kind: 'evil', note: stored.note }
  }
  const note = stored.note?.trim()
  if (note === '平局') {
    return { winner: 'other', kind: 'draw', note }
  }
  if (!note || note === '已结束' || note === '已终止') {
    return { winner: 'other', kind: 'ended', note: note || '已结束' }
  }
  return { winner: 'other', kind: 'custom', customLabel: note, note }
}

/**
 * Resolve the match outcome for UI/read models:
 * respects explicit manual overrides (`meta.outcomeSource === 'manual'`) first,
 * then prioritizes outcomes derived from the current event log (works for legacy matches too),
 * and falls back to persisted `match.outcome` when no victory log exists.
 */
export function resolveMatchOutcome(
  match: Pick<Match, 'phases' | 'events' | 'outcome'> & {
    meta?: Match['meta']
  },
): DerivedMatchOutcome | null {
  if (match.meta?.[OUTCOME_SOURCE_META_KEY] === 'manual') {
    return derivedFromStoredOutcome(match.outcome)
  }

  const fromEvents = deriveMatchOutcomeFromEvents(match)
  if (fromEvents) return fromEvents

  return derivedFromStoredOutcome(match.outcome)
}

/**
 * Synchronize `match.outcome` with the current event log.
 * Called by event/phase mutations so persisted Match documents always stay in sync
 * unless explicitly locked by a manual outcome override.
 */
export function syncMatchOutcome(match: Match): Match {
  if (match.meta?.[OUTCOME_SOURCE_META_KEY] === 'manual') {
    return match
  }

  const derived = deriveMatchOutcomeFromEvents(match)
  if (!derived) {
    if (!match.outcome) return match
    const { outcome: _removed, ...rest } = match
    void _removed
    return rest
  }
  const nextOutcome: NonNullable<Match['outcome']> = {
    winner: derived.winner,
    ...(derived.note ? { note: derived.note } : {}),
  }
  if (
    match.outcome?.winner === nextOutcome.winner &&
    match.outcome?.note === nextOutcome.note
  ) {
    return match
  }
  return {
    ...match,
    outcome: nextOutcome,
  }
}
