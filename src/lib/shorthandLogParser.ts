import type { Match, Player, RoleDef, StatusPatch } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { playerMentionToken } from './customTextCompose'
import {
  buildFangGuJumpSnippet,
  deriveGlobalFangGuJumpState,
  FANG_GU_JUMP_PAYLOAD_KEY,
  isTrueOutsider,
  playerHasFangGuAbility,
} from './fangGu'
import type { PlayerStatusSyncResult } from './playerStatusSync'
import type { EffectivePlayer, PlayerTimeline } from './playerTimeline'
import { getRoleMentionSearchNames, localizeRoleName } from './roleLocalization'

export type ShorthandNominateVoterMode = 'none' | 'show' | 'stats-only'

export type ShorthandCommand =
  | 'last-night-death-revive'
  | 'today-votes'
  | 'advance-phase'

export type ShorthandMatchedKind =
  | 'choose'
  | 'choose-learn'
  | 'choose-effect'
  | 'learn'
  | 'nominate'
  | 'death-revive'
  | 'status'
  | 'claim'
  | 'role-change'
  | 'alignment-change'
  | 'gain-ability'
  | 'lose-ability'
  | 'custom-fallback'

export type ShorthandLearnMeta =
  | { kind: 'number'; numberValue: string; numberSuffix: string }
  | { kind: 'yes-no'; yesNo: 'yes' | 'no' }
  | { kind: 'player-is-role'; targetId: string; roleId: string }
  | { kind: 'two-players-role'; targetIds: [string, string]; roleId: string }
  | { kind: 'players'; targetIds: string[] }
  | { kind: 'roles'; roleIds: string[] }
  | { kind: 'alignment'; targetId?: string; alignment: 'good' | 'evil' }
  | { kind: 'custom'; customText: string }

export type ShorthandStructuredMeta =
  | {
      kind: 'choose-players'
      actorId: string
      targetIds: string[]
      note?: string
      effect?:
        | 'target-poisoned'
        | 'target-drunk'
        | 'target-died'
        | 'target-revived'
        | 'fanggu-jump'
    }
  | {
      kind: 'choose-no-one'
      actorId: string
    }
  | {
      kind: 'choose-role'
      actorId: string
      roleId: string
    }
  | {
      kind: 'choose-learn'
      actorId: string
      targetIds: string[]
      chooseSnippet: string
      learn: ShorthandLearnMeta
    }
  | {
      kind: 'learn'
      actorId: string
      learn: ShorthandLearnMeta
    }
  | {
      kind: 'nominate'
      actorId: string
      optionId:
        | 'nominate-player-with-votes'
        | 'nominate-player-no-votes'
        | 'nominate-storyteller'
      targetId?: string
      nomineeStoryteller?: boolean
      votes?: number
      voterIds: string[]
      voterMode: ShorthandNominateVoterMode
    }
  | {
      kind: 'death-revive'
      actorId: string
      categoryId: 'death' | 'no-death' | 'revive'
      optionId: 'died' | 'died-by-execution' | 'no-death' | 'revived'
    }
  | {
      kind: 'executed-simple'
      actorId: string
    }
  | {
      kind: 'status'
      actorId: string
      optionId:
        | 'poisoned'
        | 'drunk'
        | 'mad'
        | 'recover-poison'
        | 'recover-drunk'
        | 'recover-mad'
    }
  | {
      kind: 'claim'
      actorId: string
      roleId?: string
      customText?: string
    }
  | {
      kind: 'role-change'
      actorId: string
      roleId: string
      overrideRoleId?: string
    }
  | {
      kind: 'alignment-change'
      actorId: string
      alignment: 'good' | 'evil'
    }
  | {
      kind: 'gain-ability'
      actorId: string
      roleId: string
    }
  | {
      kind: 'lose-ability'
      actorId: string
      mode: 'role' | 'all-gained' | 'own' | 'restore-own'
      roleId?: string
    }

export type ShorthandParseResult =
  | {
      kind: 'command'
      command: ShorthandCommand
      summary: string
    }
  | {
      kind: 'event'
      matchedKind: ShorthandMatchedKind
      summary: string
      text: string
      actorPlayerIds: string[]
      targetPlayerIds: string[]
      payload?: Record<string, unknown>
      statusApply?: StatusPatch[]
      shorthandMeta?: ShorthandStructuredMeta
    }

const CN_DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
}

const CN_SEAT_DIGIT: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
}

/** Normalize full-width characters/whitespace while preserving meaningful Chinese punctuation. */
function normalizeInput(raw: string): string {
  return raw
    .replace(/\u3000/g, ' ')
    .replace(/[\uFF01-\uFF5E]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
    )
    .replace(/\s+/g, ' ')
    .trim()
}

function ensurePeriod(text: string, locale: AppLocale = 'zh-CN'): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  if (/[。.!！？?…]$/.test(trimmed)) return trimmed
  return locale === 'en' ? `${trimmed}.` : `${trimmed}。`
}

/** Parse Chinese integer 0..99 or Arabic signed integer. */
function parseGeneralInteger(raw: string): number | null {
  const trimmed = raw.trim()
  if (/^-?\d+$/.test(trimmed)) {
    const n = Number.parseInt(trimmed, 10)
    return Number.isFinite(n) ? n : null
  }
  if (/^[零〇一二两三四五六七八九十]+$/.test(trimmed)) {
    if (trimmed.length === 1) {
      return CN_DIGIT[trimmed] ?? null
    }
    if (trimmed === '十') return 10
    if (trimmed.startsWith('十') && trimmed.length === 2) {
      const ones = CN_DIGIT[trimmed[1]!]
      return ones !== undefined ? 10 + ones : null
    }
    if (trimmed.endsWith('十') && trimmed.length === 2) {
      const tens = CN_DIGIT[trimmed[0]!]
      return tens !== undefined ? tens * 10 : null
    }
    if (trimmed.length === 3 && trimmed[1] === '十') {
      const tens = CN_DIGIT[trimmed[0]!]
      const ones = CN_DIGIT[trimmed[2]!]
      return tens !== undefined && ones !== undefined ? tens * 10 + ones : null
    }
  }
  return null
}

/** Parse a 1-based seat number (`3`, `3号`, `#3`, `Seat 3`, `Player 3`, `p3`, `三号`). */
function parseSeatNumber(
  token: string,
  options: { allowBareChineseSingle?: boolean } = {},
): number | null {
  let s = token.trim()
  if (!s) return null
  s = s.replace(/^(?:seat|player)\s+/i, '').trim()
  if (/^p\d{1,2}$/i.test(s)) {
    s = s.slice(1)
  }
  if (s.startsWith('#')) s = s.slice(1).trim()
  const hadHaoSuffix = /号(?:玩家)?$/.test(s)
  if (hadHaoSuffix) {
    s = s.replace(/号(?:玩家)?$/, '').trim()
  }
  if (/^\d+$/.test(s)) {
    const n = Number.parseInt(s, 10)
    return n >= 1 && n <= 99 ? n : null
  }
  if (!hadHaoSuffix && !options.allowBareChineseSingle) {
    return null
  }
  if (hadHaoSuffix && s === '两') return 2
  if (s.length === 1 && CN_SEAT_DIGIT[s] !== undefined) {
    return CN_SEAT_DIGIT[s]!
  }
  if (/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(s)) {
    const parsed = parseGeneralInteger(s)
    return parsed !== null && parsed >= 1 && parsed <= 99 ? parsed : null
  }
  return null
}

function buildPlayerResolver(players: readonly Player[]) {
  const sorted = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const bySeat = new Map<number, Player>()
  for (const p of sorted) {
    bySeat.set(p.seatIndex + 1, p)
  }
  const byNameLen = sorted
    .slice()
    .sort((a, b) => b.name.length - a.name.length)
  const byId = new Map(sorted.map((p) => [p.id, p]))

  function resolveOne(
    rawToken: string,
    opts?: { allowBareChineseSingle?: boolean },
  ): Player | null {
    let token = rawToken.trim()
    if (!token) return null
    if (token.startsWith('@#')) {
      return byId.get(token.slice(2)) ?? null
    }
    if (token.startsWith('#') || token.startsWith('&')) {
      token = token.slice(1).trim()
    }
    const seat = parseSeatNumber(token, opts)
    if (seat !== null) {
      return bySeat.get(seat) ?? null
    }
    const lower = token.toLowerCase()
    const exact = byNameLen.find((p) => p.name.trim().toLowerCase() === lower)
    return exact ?? null
  }

  /** Split multi-player text (`5 7`, `5、7`, `5号和7号`, `一二六`) into resolved players. */
  function resolveMany(raw: string): Player[] | null {
    const trimmed = raw.trim()
    if (!trimmed) return null

    // Handle contiguous single-digit Chinese voice dictation like `一二六` when <= 5 chars
    if (/^[一二三四五六七八九]{2,6}$/.test(trimmed)) {
      const list: Player[] = []
      for (const ch of trimmed) {
        const p = resolveOne(ch, { allowBareChineseSingle: true })
        if (!p) return null
        if (!list.some((x) => x.id === p.id)) list.push(p)
      }
      return list.length > 0 ? list : null
    }

    const parts = trimmed
      .split(/[\s,，、/]+|(?:和|与|以及|跟)|\band\b/i)
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length === 0) return null

    const out: Player[] = []
    for (const part of parts) {
      const p = resolveOne(part, { allowBareChineseSingle: true })
      if (!p) return null
      if (!out.some((x) => x.id === p.id)) out.push(p)
    }
    return out.length > 0 ? out : null
  }

  return { sorted, bySeat, byNameLen, resolveOne, resolveMany }
}

function buildRoleResolver(roles: readonly RoleDef[], locale: AppLocale = 'zh-CN') {
  const entries: Array<{ name: string; role: RoleDef }> = []
  const seen = new Set<string>()
  for (const r of roles) {
    for (const candidate of getRoleMentionSearchNames(r)) {
      const trimmed = candidate.trim()
      if (!trimmed) continue
      const key = `${r.id}::${trimmed.toLowerCase()}`
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({ name: trimmed, role: r })
    }
  }
  entries.sort((a, b) => b.name.length - a.name.length)

  const matchesLeading = (rest: string, entryName: string): boolean => {
    if (/[A-Za-z]/.test(entryName)) {
      if (rest.slice(0, entryName.length).toLowerCase() !== entryName.toLowerCase()) {
        return false
      }
      return !/[A-Za-z0-9]/.test(rest[entryName.length] ?? '')
    }
    return rest.startsWith(entryName)
  }

  function isExactMatch(raw: string, role: RoleDef): boolean {
    const cleaned = raw.trim().replace(/^@/, '').trim().toLowerCase()
    if (!cleaned) return false
    return getRoleMentionSearchNames(role).some(
      (n) => n.trim().toLowerCase() === cleaned,
    )
  }

  function resolveExactOrLeading(raw: string): RoleDef | null {
    const cleaned = raw.trim().replace(/^@/, '').trim()
    if (!cleaned) return null
    const lower = cleaned.toLowerCase()
    const exact = entries.find((e) => e.name.toLowerCase() === lower)
    if (exact) return exact.role
    return entries.find((e) => matchesLeading(cleaned, e.name))?.role ?? null
  }

  function resolveManyRoles(raw: string): RoleDef[] | null {
    let rest = raw.trim()
    if (!rest) return null
    const found: RoleDef[] = []
    while (rest.length > 0) {
      rest = rest.replace(/^@/, '').trim()
      const hit = entries.find((e) => matchesLeading(rest, e.name))
      if (!hit) return null
      if (!found.some((x) => x.id === hit.role.id)) found.push(hit.role)
      rest = rest.slice(hit.name.length).trim()
      if (!rest) break
      const sep = rest.match(/^(?:[,，、/]+|(?:和|与|以及|and|&)\b)\s*/i)
      if (sep) {
        rest = rest.slice(sep[0].length).trim()
      }
    }
    return found.length > 0 ? found : null
  }

  function displayName(role: RoleDef): string {
    return localizeRoleName(role, locale)
  }

  return {
    byNameLen: roles
      .slice()
      .filter((r) => r.name.trim().length > 0)
      .sort((a, b) => b.name.length - a.name.length),
    isExactMatch,
    resolveExactOrLeading,
    resolveManyRoles,
    displayName,
  }
}

/**
 * Consume a leading player expression (e.g. `3`, `3号`, `三号`, `#小明`, `小明`)
 * from `text`, returning `{ player, rest }`.
 */
function consumeLeadingPlayer(
  text: string,
  resolver: ReturnType<typeof buildPlayerResolver>,
): { player: Player; rest: string } | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  const tokenMatch = trimmed.match(/^(@#[A-Za-z0-9_-]+)(.*)$/)
  if (tokenMatch) {
    const p = resolver.resolveOne(tokenMatch[1]!)
    if (p) return { player: p, rest: tokenMatch[2]!.trim() }
  }

  const matchLeadingPlayerByName = (
    nameSource: string,
  ): { player: Player; rest: string } | null => {
    const lowerSource = nameSource.toLowerCase()
    for (const p of resolver.byNameLen) {
      if (!p.name) continue
      if (lowerSource.startsWith(p.name.toLowerCase())) {
        const nextCh = nameSource[p.name.length] ?? ''
        if (/[A-Za-z0-9]/.test(p.name.slice(-1)) && /[A-Za-z0-9]/.test(nextCh)) {
          continue
        }
        return {
          player: p,
          rest: nameSource.slice(p.name.length).trim(),
        }
      }
    }
    return null
  }

  if (trimmed.startsWith('#') || trimmed.startsWith('&')) {
    const directHit = matchLeadingPlayerByName(trimmed.slice(1))
    if (directHit) return directHit
  }

  const engSeatMatch = trimmed.match(
    /^(?:(?:seat|player)\s*#?\d{1,2}|p\d{1,2})(?=$|[\s,，、:：;；/]|[^\d])/i,
  )
  if (engSeatMatch) {
    const p = resolver.resolveOne(engSeatMatch[0]!)
    if (p) {
      return {
        player: p,
        rest: trimmed.slice(engSeatMatch[0]!.length).trim(),
      }
    }
  }

  const arabicMatch = trimmed.match(/^(?:#?\d{1,2}(?:号(?:玩家)?)?)(?=$|[\s,，、:：;；/]|[^\d])/u)
  if (arabicMatch) {
    const p = resolver.resolveOne(arabicMatch[0]!)
    if (p) {
      return {
        player: p,
        rest: trimmed.slice(arabicMatch[0]!.length).trim(),
      }
    }
  }

  const cnMatch = trimmed.match(
    /^(?:[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])号(?:玩家)?/,
  )
  if (cnMatch) {
    const p = resolver.resolveOne(cnMatch[0]!)
    if (p) {
      return {
        player: p,
        rest: trimmed.slice(cnMatch[0]!.length).trim(),
      }
    }
  }

  const bareCnMatch = trimmed.match(
    /^([一二三四五六七八九]|十[一二三四五六七八九]?)(?=\s)/,
  )
  if (bareCnMatch) {
    const p = resolver.resolveOne(bareCnMatch[1]!, {
      allowBareChineseSingle: true,
    })
    if (p) {
      return {
        player: p,
        rest: trimmed.slice(bareCnMatch[1]!.length).trim(),
      }
    }
  }

  return matchLeadingPlayerByName(trimmed)
}

function replaceSigilPlayerName(
  text: string,
  sigil: '#' | '&',
  playerName: string,
  replacement: string,
): string {
  const needle = `${sigil}${playerName}`
  let out = ''
  let cursor = 0
  while (cursor < text.length) {
    const hit = text.indexOf(needle, cursor)
    if (hit === -1) {
      out += text.slice(cursor)
      break
    }
    const prev = hit > 0 ? text[hit - 1] : ''
    if (sigil === '#' && (prev === '@' || prev === '[')) {
      out += text.slice(cursor, hit + 1)
      cursor = hit + 1
      continue
    }
    out += text.slice(cursor, hit) + replacement
    cursor = hit + needle.length
  }
  return out
}

function replaceMentionsForFallback(
  text: string,
  players: ReturnType<typeof buildPlayerResolver>,
  roles: ReturnType<typeof buildRoleResolver>,
): string {
  let out = text

  // 1. Explicit seat refs like `3号` or `三号` (only with `号` so arbitrary numbers stay untouched).
  out = out.replace(
    /(\d{1,2}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])号(?:玩家)?/g,
    (full) => {
      const p = players.resolveOne(full)
      return p ? playerMentionToken(p.id) : full
    },
  )

  // 2. `#玩家名` (and legacy `&玩家名`) -> `@#id` (guarding `@#` & `[#` prefixes)
  for (const p of players.byNameLen) {
    if (!p.name) continue
    const token = playerMentionToken(p.id)
    out = replaceSigilPlayerName(out, '#', p.name, token)
    out = replaceSigilPlayerName(out, '&', p.name, token)
  }

  // 3. Ensure plain script role names prefixed with `@` stay `@roleName`
  for (const r of roles.byNameLen) {
    if (!r.name || out.includes(`@${r.name}`)) continue
    // Only auto-tag role names if prefixed by `#`/`@` or standalone phrase? Leave plain words safe unless `@role` was typed.
  }

  return out
}

function parseLearnClauseBody(
  bodyRaw: string,
  playerResolver: ReturnType<typeof buildPlayerResolver>,
  roleResolver: ReturnType<typeof buildRoleResolver>,
  locale: AppLocale = 'zh-CN',
): { clause: string; targetIds: string[]; learnMeta?: ShorthandLearnMeta } {
  const isEn = locale === 'en'
  const body = bodyRaw.replace(/^(?:[了:：\s]+|that\b\s*)/i, '').trim()
  if (!body) {
    return {
      clause: isEn ? 'learned information' : '得知了信息',
      targetIds: [],
    }
  }

  // Yes / No
  if (/^(?:是|有|对|yes)$/i.test(body)) {
    return {
      clause: isEn ? 'learned: "Yes"' : '得知了：「是」',
      targetIds: [],
      learnMeta: { kind: 'yes-no', yesNo: 'yes' },
    }
  }
  if (/^(?:否|没有|无|非|不|不是|no)$/i.test(body)) {
    return {
      clause: isEn ? 'learned: "No"' : '得知了：「否」',
      targetIds: [],
      learnMeta: { kind: 'yes-no', yesNo: 'no' },
    }
  }

  // Pure number (or number + unit)
  const numMatch = body.match(/^(\d+|[零〇一二两三四五六七八九十]{1,3})(?:\s*(.+))?$/)
  if (numMatch) {
    const num = parseGeneralInteger(numMatch[1]!)
    if (num !== null) {
      const unit = numMatch[2]?.trim() ?? ''
      if (!unit) {
        return {
          clause: isEn ? `learned a number: ${num}` : `得知了一个数字：${num}`,
          targetIds: [],
          learnMeta: {
            kind: 'number',
            numberValue: String(num),
            numberSuffix: '',
          },
        }
      }
      // Check if trailing unit is actually a target player + role (e.g. `1 2 Washerwoman`)
      const unitParts = unit.split(/\s+/)
      const normalizedUnitParts =
        unitParts[0]?.toLowerCase() === 'and' || unitParts[0] === '&'
          ? unitParts.slice(1)
          : unitParts
      if (normalizedUnitParts.length >= 2 && num >= 1) {
        const p1 = playerResolver.bySeat.get(num)
        const p2 = playerResolver.resolveOne(normalizedUnitParts[0]!, {
          allowBareChineseSingle: true,
        })
        const trailingRoleRaw = normalizedUnitParts
          .slice(1)
          .join(' ')
          .replace(/^(?:is|are)\s+/i, '')
          .trim()
        const role = roleResolver.resolveExactOrLeading(trailingRoleRaw)
        if (p1 && p2 && role && roleResolver.isExactMatch(trailingRoleRaw, role)) {
          const rName = roleResolver.displayName(role)
          return {
            clause: isEn
              ? `learned: one of ${playerMentionToken(p1.id)} or ${playerMentionToken(p2.id)} is @${rName}`
              : `得知了：${playerMentionToken(p1.id)}和${playerMentionToken(p2.id)}之一是@${rName}`,
            targetIds: [p1.id, p2.id],
            learnMeta: {
              kind: 'two-players-role',
              targetIds: [p1.id, p2.id],
              roleId: role.id,
            },
          }
        }
      }
      const maybePlayer = playerResolver.bySeat.get(num)
      const cleanedUnitRole = unit.replace(/^(?:是|is)\s+/i, '').trim()
      const maybeRole = roleResolver.resolveExactOrLeading(cleanedUnitRole)
      if (maybePlayer && maybeRole && roleResolver.isExactMatch(cleanedUnitRole, maybeRole)) {
        const rName = roleResolver.displayName(maybeRole)
        return {
          clause: isEn
            ? `learned: ${playerMentionToken(maybePlayer.id)} is @${rName}`
            : `得知了：${playerMentionToken(maybePlayer.id)}是@${rName}`,
          targetIds: [maybePlayer.id],
          learnMeta: {
            kind: 'player-is-role',
            targetId: maybePlayer.id,
            roleId: maybeRole.id,
          },
        }
      }
      return {
        clause: isEn ? `learned: ${num} ${unit}` : `得知了：${num}${unit}`,
        targetIds: [],
        learnMeta: {
          kind: 'number',
          numberValue: String(num),
          numberSuffix: unit,
        },
      }
    }
  }

  // `X 是 角色` / `X号是洗衣妇` / `X 善良` / `1 is Washerwoman` / `1 and 2 are Imp`
  const leadPlayer = consumeLeadingPlayer(body, playerResolver)
  if (leadPlayer) {
    const rest = leadPlayer.rest.replace(/^(?:[和与,]|and\b|&|or\b)\s*/i, '').trim()
    const secondPlayer = rest ? consumeLeadingPlayer(rest, playerResolver) : null
    if (secondPlayer) {
      const afterSecond = secondPlayer.rest
        .replace(/^(?:之一|中有人|之中有)?(?:是|为)?\s*/i, '')
        .replace(/^(?:is|are)\s+/i, '')
        .trim()
      const role = roleResolver.resolveExactOrLeading(afterSecond)
      if (role && roleResolver.isExactMatch(afterSecond, role)) {
        const rName = roleResolver.displayName(role)
        return {
          clause: isEn
            ? `learned: one of ${playerMentionToken(leadPlayer.player.id)} or ${playerMentionToken(secondPlayer.player.id)} is @${rName}`
            : `得知了：${playerMentionToken(leadPlayer.player.id)}和${playerMentionToken(secondPlayer.player.id)}之一是@${rName}`,
          targetIds: [leadPlayer.player.id, secondPlayer.player.id],
          learnMeta: {
            kind: 'two-players-role',
            targetIds: [leadPlayer.player.id, secondPlayer.player.id],
            roleId: role.id,
          },
        }
      }
    }

    const cleanAfterLead = leadPlayer.rest
      .replace(/^(?:是|为|(?:is|as)\b)\s*/i, '')
      .trim()
    if (/^(?:(?:善良|好人)(?:阵营)?|good(?:\s+team)?)$/i.test(cleanAfterLead)) {
      return {
        clause: isEn
          ? `learned: ${playerMentionToken(leadPlayer.player.id)} is Good`
          : `得知了：${playerMentionToken(leadPlayer.player.id)}是善良阵营`,
        targetIds: [leadPlayer.player.id],
        learnMeta: {
          kind: 'alignment',
          targetId: leadPlayer.player.id,
          alignment: 'good',
        },
      }
    }
    if (/^(?:(?:邪恶|坏人)(?:阵营)?|evil(?:\s+team)?)$/i.test(cleanAfterLead)) {
      return {
        clause: isEn
          ? `learned: ${playerMentionToken(leadPlayer.player.id)} is Evil`
          : `得知了：${playerMentionToken(leadPlayer.player.id)}是邪恶阵营`,
        targetIds: [leadPlayer.player.id],
        learnMeta: {
          kind: 'alignment',
          targetId: leadPlayer.player.id,
          alignment: 'evil',
        },
      }
    }
    const role = roleResolver.resolveExactOrLeading(cleanAfterLead)
    if (role && roleResolver.isExactMatch(cleanAfterLead, role)) {
      const rName = roleResolver.displayName(role)
      return {
        clause: isEn
          ? `learned: ${playerMentionToken(leadPlayer.player.id)} is @${rName}`
          : `得知了：${playerMentionToken(leadPlayer.player.id)}是@${rName}`,
        targetIds: [leadPlayer.player.id],
        learnMeta: {
          kind: 'player-is-role',
          targetId: leadPlayer.player.id,
          roleId: role.id,
        },
      }
    }
  }

  // Multi-role or single role: `得知 洗衣妇` / `learned Chef, Investigator`
  const manyRoles = roleResolver.resolveManyRoles(body)
  if (manyRoles) {
    const joinedRoles = manyRoles
      .map((r) => `@${roleResolver.displayName(r)}`)
      .join(isEn ? ', ' : '、')
    return {
      clause: isEn ? `learned: ${joinedRoles}` : `得知了：${joinedRoles}`,
      targetIds: [],
      learnMeta: {
        kind: 'roles',
        roleIds: manyRoles.map((r) => r.id),
      },
    }
  }

  // Many players: `得知 2 5`
  const manyPlayers = playerResolver.resolveMany(body)
  if (manyPlayers) {
    const joinedPlayers = manyPlayers
      .map((p) => playerMentionToken(p.id))
      .join(isEn ? ', ' : '、')
    return {
      clause: isEn ? `learned: ${joinedPlayers}` : `得知了：${joinedPlayers}`,
      targetIds: manyPlayers.map((p) => p.id),
      learnMeta: {
        kind: 'players',
        targetIds: manyPlayers.map((p) => p.id),
      },
    }
  }

  const customResolved = replaceMentionsForFallback(
    body,
    playerResolver,
    roleResolver,
  )
  return {
    clause: isEn ? `learned: ${customResolved}` : `得知了：${customResolved}`,
    targetIds: [],
    learnMeta: { kind: 'custom', customText: customResolved },
  }
}

/**
 * Parse a one-line desktop shorthand or Chinese voice-IME utterance into
 * either a quick phase/report command or a canonical Match `GameEvent` input.
 */
export function parseShorthandLogInput(
  rawInput: string,
  match: Match,
  options: {
    nominateVoterMode?: ShorthandNominateVoterMode
    locale?: AppLocale
    phaseId?: string
    effectivePlayers?: readonly EffectivePlayer[]
    liveStatusSync?: PlayerStatusSyncResult
    timeline?: PlayerTimeline
  } = {},
): ShorthandParseResult | null {
  const normalized = normalizeInput(rawInput)
  if (!normalized) return null

  const locale = options.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const sep = isEn ? ', ' : '、'
  const voterMode = options.nominateVoterMode ?? 'none'
  const playerResolver = buildPlayerResolver(match.players)
  const roleResolver = buildRoleResolver(match.script.roles, locale)

  // 1. Slash / direct quick commands
  if (
    /^\/?(?:昨夜(?:死活|死亡|情况)?|平安夜|last\s*night(?:'s)?(?:\s*deaths?)?|deaths?)$/i.test(
      normalized,
    )
  ) {
    return {
      kind: 'command',
      command: 'last-night-death-revive',
      summary: isEn ? 'Quick Report: Last Night' : '快捷生成：昨夜死活汇报',
    }
  }
  if (
    /^\/?(?:今日投票(?:统计)?|投票统计|today(?:'s)?\s*votes?|votes?)$/i.test(
      normalized,
    )
  ) {
    return {
      kind: 'command',
      command: 'today-votes',
      summary: isEn ? 'Quick Report: Today’s Votes' : '快捷打开：今日投票统计',
    }
  }
  if (
    /^\/?(?:下一阶段|进入下一阶段|切阶段|next(?:\s*phase)?)$/i.test(
      normalized,
    )
  ) {
    return {
      kind: 'command',
      command: 'advance-phase',
      summary: isEn ? 'Quick Action: Next Phase' : '快捷执行：进入下一阶段',
    }
  }

  // 1b. Direct outcome shorthands
  if (/^(?:good(?:\s+team)?\s+wins?|善良(?:阵营)?获胜)$/i.test(normalized)) {
    return {
      kind: 'event',
      matchedKind: 'custom-fallback',
      summary: isEn ? 'Outcome · Good Wins' : '胜负记录 · 善良获胜',
      text: isEn ? 'Good team wins.' : '善良阵营获胜。',
      actorPlayerIds: [],
      targetPlayerIds: [],
      payload: { logIcons: ['custom'] },
    }
  }
  if (/^(?:evil(?:\s+team)?\s+wins?|邪恶(?:阵营)?获胜)$/i.test(normalized)) {
    return {
      kind: 'event',
      matchedKind: 'custom-fallback',
      summary: isEn ? 'Outcome · Evil Wins' : '胜负记录 · 邪恶获胜',
      text: isEn ? 'Evil team wins.' : '邪恶阵营获胜。',
      actorPlayerIds: [],
      targetPlayerIds: [],
      payload: { logIcons: ['custom'] },
    }
  }
  if (/^(?:draw|平局)$/i.test(normalized)) {
    return {
      kind: 'event',
      matchedKind: 'custom-fallback',
      summary: isEn ? 'Outcome · Draw' : '胜负记录 · 平局',
      text: isEn ? 'Game ends in a draw.' : '本局游戏平局。',
      actorPlayerIds: [],
      targetPlayerIds: [],
      payload: { logIcons: ['custom'] },
    }
  }

  const lead = consumeLeadingPlayer(normalized, playerResolver)
  if (lead) {
    const actor = lead.player
    const actorToken = playerMentionToken(actor.id)
    const rest = lead.rest

    // 2. Nomination (+ optional votes + optional voters)
    const nomMatch = rest.match(
      /^(?:提名了?|提|nominated?|noms?)\s*(.+?)(?:\s*[，,]?\s*(-?\d+|[零〇一二两三四五六七八九十]{1,3})\s*(?:票|votes?)(?:\s*[，,;；:：\s]*(?:by\b\s*)?(.*))?)?$/i,
    )
    if (nomMatch) {
      const rawTarget = nomMatch[1]!.trim()
      const rawVotes = nomMatch[2]
      const rawVoters = nomMatch[3]?.trim() ?? ''

      const isStoryteller = /^(?:说书人|storyteller|st)$/i.test(rawTarget)
      const targetPlayer = isStoryteller
        ? null
        : playerResolver.resolveOne(rawTarget, { allowBareChineseSingle: true })

      if (isStoryteller || targetPlayer) {
        const parsedVotes = rawVotes ? parseGeneralInteger(rawVotes) : null
        const targetToken = isStoryteller
          ? isEn
            ? 'the Storyteller'
            : '说书人'
          : playerMentionToken(targetPlayer!.id)
        const targetIds = targetPlayer ? [targetPlayer.id] : []

        if (parsedVotes === null && !rawVotes) {
          return {
            kind: 'event',
            matchedKind: 'nominate',
            summary: isEn ? 'Structured · Nomination' : '结构化 · 提名',
            text: ensurePeriod(
              isEn
                ? `${actorToken} nominated ${targetToken}`
                : `${actorToken}提名了${targetToken}`,
              locale,
            ),
            actorPlayerIds: [actor.id],
            targetPlayerIds: targetIds,
            payload: { logIcons: ['nominate-execute'] },
            shorthandMeta: {
              kind: 'nominate',
              actorId: actor.id,
              optionId: isStoryteller
                ? 'nominate-storyteller'
                : 'nominate-player-no-votes',
              ...(targetPlayer ? { targetId: targetPlayer.id } : {}),
              ...(isStoryteller ? { nomineeStoryteller: true } : {}),
              voterIds: [],
              voterMode,
            },
          }
        }

        const votes = parsedVotes ?? 0
        const voters = rawVoters ? playerResolver.resolveMany(rawVoters) : null
        if (!rawVoters || voters) {
          const voterIds = voters ? voters.map((v) => v.id) : []
          const voterTokens = voters
            ? voters.map((v) => playerMentionToken(v.id))
            : []
          const showVotersInText =
            voterMode === 'show' && voterTokens.length > 0
          const text = isEn
            ? showVotersInText
              ? ensurePeriod(
                  `${actorToken} nominated ${targetToken} (${votes} ${votes === 1 ? 'vote' : 'votes'}, voters: ${voterTokens.join(', ')})`,
                  locale,
                )
              : ensurePeriod(
                  `${actorToken} nominated ${targetToken} (${votes} ${votes === 1 ? 'vote' : 'votes'})`,
                  locale,
                )
            : showVotersInText
              ? ensurePeriod(
                  `${actorToken}提名了${targetToken}（${votes}票，投票：${voterTokens.join('、')}）`,
                  locale,
                )
              : ensurePeriod(`${actorToken}提名了${targetToken}（${votes}票）`, locale)

          const voteRecords =
            voterIds.length > 0
              ? [
                  {
                    voterIds,
                    ...(targetPlayer ? { nomineeId: targetPlayer.id } : {}),
                    ...(isStoryteller ? { nomineeStoryteller: true } : {}),
                    votes,
                    hiddenInText: !showVotersInText,
                  },
                ]
              : undefined

          return {
            kind: 'event',
            matchedKind: 'nominate',
            summary: isEn
              ? voterIds.length > 0
                ? `Structured · Nomination (${votes} votes, ${voterIds.length} voters)`
                : `Structured · Nomination (${votes} votes)`
              : voterIds.length > 0
                ? `结构化 · 提名（${votes}票，${voterIds.length}名投票人）`
                : `结构化 · 提名（${votes}票）`,
            text,
            actorPlayerIds: [actor.id],
            targetPlayerIds: targetIds,
            payload: {
              logIcons: ['nominate-execute'],
              ...(voteRecords ? { voteRecords } : {}),
            },
            shorthandMeta: {
              kind: 'nominate',
              actorId: actor.id,
              optionId: isStoryteller
                ? 'nominate-storyteller'
                : 'nominate-player-with-votes',
              ...(targetPlayer ? { targetId: targetPlayer.id } : {}),
              ...(isStoryteller ? { nomineeStoryteller: true } : {}),
              votes,
              voterIds,
              voterMode:
                voterIds.length > 0 && voterMode === 'none'
                  ? 'stats-only'
                  : voterMode,
            },
          }
        }
      }
    }

    // 3. Choose + Learn combo (`3 选 5 7 得知 1` / `3 chose 5 7 learned 1`)
    const chooseLearnMatch = rest.match(
      /^(?:选择了?|选|chose|choose|picked?)\s+(.+?)(?:\s*[，,]?\s*(?:得知了?|得知|结果是?|learned|learnt)\s*(.+)|\s+(是|有|否|没有|无|yes|no))$/i,
    )
    if (chooseLearnMatch) {
      const targets = playerResolver.resolveMany(chooseLearnMatch[1]!)
      const learnRaw = (chooseLearnMatch[2] ?? chooseLearnMatch[3] ?? '').trim()
      if (targets && targets.length > 0 && learnRaw) {
        const { clause, targetIds: extraTargets, learnMeta } = parseLearnClauseBody(
          learnRaw,
          playerResolver,
          roleResolver,
          locale,
        )
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const combinedTargets = Array.from(
          new Set([...targets.map((p) => p.id), ...extraTargets]),
        )
        const chooseSnippet = isEn
          ? `${actorToken} chose ${targetTokens.join(', ')}`
          : `${actorToken}选择了${targetTokens.join('、')}`
        const fullLearn = isEn ? `, and ${clause}` : `，${clause}`
        return {
          kind: 'event',
          matchedKind: 'choose-learn',
          summary: isEn ? 'Structured · Choose & Learn' : '结构化 · 选择并得知',
          text: ensurePeriod(`${chooseSnippet}${fullLearn}`, locale),
          actorPlayerIds: [actor.id],
          targetPlayerIds: combinedTargets,
          payload: { logIcons: ['choose', 'learn'] },
          ...(learnMeta
            ? {
                shorthandMeta: {
                  kind: 'choose-learn',
                  actorId: actor.id,
                  targetIds: targets.map((p) => p.id),
                  chooseSnippet,
                  learn: learnMeta,
                },
              }
            : {}),
        }
      }
    }

    // 4. Choose + side-effect / protection / plain choose
    const poisonVerbMatch = rest.match(/^(?:下毒了?|毒死了?|毒|poisoned|poison)\s+(.+)$/i)
    if (poisonVerbMatch) {
      const targets = playerResolver.resolveMany(poisonVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: isEn ? 'Structured · Choose & Poison' : '结构化 · 选择并下毒',
          text: ensurePeriod(
            isEn
              ? `${actorToken} chose ${targetTokens.join(', ')}, ${targetTokens.join(', ')} became poisoned`
              : `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}中毒了`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: targetIds,
          payload: { logIcons: ['choose', 'poison-drunk'] },
          shorthandMeta: {
            kind: 'choose-players',
            actorId: actor.id,
            targetIds,
            effect: 'target-poisoned',
          },
        }
      }
    }

    const killVerbMatch = rest.match(/^(?:击杀了?|杀了?|杀|killed|kill)\s+(.+)$/i)
    if (killVerbMatch) {
      const targets = playerResolver.resolveMany(killVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)

        if (targets.length === 1) {
          const activePlayers = options.effectivePlayers ?? match.players
          const actorEffective =
            activePlayers.find((p) => p.id === actor.id) ?? actor
          const targetEffective =
            activePlayers.find((p) => p.id === targets[0]!.id) ?? targets[0]!
          if (
            playerHasFangGuAbility(actorEffective, match.script.roles) &&
            isTrueOutsider(targetEffective, match.script.roles)
          ) {
            const jumpState = deriveGlobalFangGuJumpState(match, {
              upToPhaseId: options.phaseId,
              timeline: options.timeline,
            })
            const actorStatus = options.liveStatusSync?.byPlayerId.get(actor.id)
            const actorImpaired = Boolean(
              actorStatus?.conditions.includes('poisoned') ||
                actorStatus?.conditions.includes('drunk') ||
                actorEffective.cognitiveOverrideRoleId,
            )
            if (!jumpState.used && !actorImpaired) {
              return {
                kind: 'event',
                matchedKind: 'choose-effect',
                summary: isEn
                  ? 'Structured · Fang Gu Jump'
                  : '结构化 · 方古转化外来者',
                text: ensurePeriod(
                  buildFangGuJumpSnippet({
                    actorToken,
                    targetToken: targetTokens[0]!,
                    scriptRoles: match.script.roles,
                    locale,
                  }),
                  locale,
                ),
                actorPlayerIds: [actor.id],
                targetPlayerIds: targetIds,
                payload: {
                  logIcons: ['choose', 'role-change', 'death-revive'],
                  [FANG_GU_JUMP_PAYLOAD_KEY]: true,
                },
                shorthandMeta: {
                  kind: 'choose-players',
                  actorId: actor.id,
                  targetIds,
                  effect: 'fanggu-jump',
                },
              }
            }
            if (jumpState.used) {
              return {
                kind: 'event',
                matchedKind: 'choose-effect',
                summary: isEn
                  ? 'Structured · Choose & Kill (Jump used)'
                  : '结构化 · 选择并击杀（方古转化已用）',
                text: ensurePeriod(
                  isEn
                    ? `${actorToken} chose ${targetTokens.join(', ')}, ${targetTokens.join(', ')} died`
                    : `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}死亡了`,
                  locale,
                ),
                actorPlayerIds: [actor.id],
                targetPlayerIds: targetIds,
                payload: { logIcons: ['choose', 'death-revive'] },
                shorthandMeta: {
                  kind: 'choose-players',
                  actorId: actor.id,
                  targetIds,
                  effect: 'target-died',
                },
              }
            }
          }
        }

        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: isEn ? 'Structured · Choose & Kill' : '结构化 · 选择并击杀',
          text: ensurePeriod(
            isEn
              ? `${actorToken} chose ${targetTokens.join(', ')}, ${targetTokens.join(', ')} died`
              : `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}死亡了`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: targetIds,
          payload: { logIcons: ['choose', 'death-revive'] },
          shorthandMeta: {
            kind: 'choose-players',
            actorId: actor.id,
            targetIds,
            effect: 'target-died',
          },
        }
      }
    }

    const drunkVerbMatch = rest.match(/^(?:使.+?醉酒|醉了?|醉|drunked|make drunk)\s+(.+)$/i)
    if (drunkVerbMatch) {
      const targets = playerResolver.resolveMany(drunkVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: isEn ? 'Structured · Choose & Drunk' : '结构化 · 选择并醉酒',
          text: ensurePeriod(
            isEn
              ? `${actorToken} chose ${targetTokens.join(', ')}, ${targetTokens.join(', ')} became drunk`
              : `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}醉酒了`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: targetIds,
          payload: { logIcons: ['choose', 'poison-drunk'] },
          shorthandMeta: {
            kind: 'choose-players',
            actorId: actor.id,
            targetIds,
            effect: 'target-drunk',
          },
        }
      }
    }

    const protectVerbMatch = rest.match(/^(?:保护了?|守护了?|护|protected|protect)\s+(.+)$/i)
    if (protectVerbMatch) {
      const targets = playerResolver.resolveMany(protectVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: isEn ? 'Structured · Protect Target' : '结构化 · 保护目标',
          text: ensurePeriod(
            isEn
              ? `${actorToken} chose ${targetTokens.join(', ')} (Protected)`
              : `${actorToken}选择了${targetTokens.join('、')}（保护）`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: targetIds,
          payload: { logIcons: ['choose'] },
          shorthandMeta: {
            kind: 'choose-players',
            actorId: actor.id,
            targetIds,
            note: isEn ? '(Protected)' : '（保护）',
          },
        }
      }
    }

    const chooseMatch = rest.match(/^(?:选择了?|选|chose|choose|picked?)\s*(.+)$/i)
    if (chooseMatch) {
      const rawBody = chooseMatch[1]!.trim()
      if (/^(?:无|无人|没有|不选|no\s*one|nobody|none|nothing)$/i.test(rawBody)) {
        return {
          kind: 'event',
          matchedKind: 'choose',
          summary: isEn ? 'Structured · Chose No One' : '结构化 · 未选择目标',
          text: ensurePeriod(
            isEn ? `${actorToken} chose no one` : `${actorToken}没有选择任何玩家`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: [],
          payload: { logIcons: ['choose'] },
          shorthandMeta: {
            kind: 'choose-no-one',
            actorId: actor.id,
          },
        }
      }
      const targets = playerResolver.resolveMany(rawBody)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose',
          summary: isEn
            ? `Structured · Chose ${targets.length} players`
            : `结构化 · 选择 ${targets.length} 名玩家`,
          text: ensurePeriod(
            isEn
              ? `${actorToken} chose ${targetTokens.join(', ')}`
              : `${actorToken}选择了${targetTokens.join('、')}`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: targetIds,
          payload: { logIcons: ['choose'] },
          shorthandMeta: {
            kind: 'choose-players',
            actorId: actor.id,
            targetIds,
          },
        }
      }
      const role = roleResolver.resolveExactOrLeading(rawBody)
      if (role && roleResolver.isExactMatch(rawBody, role)) {
        const rName = roleResolver.displayName(role)
        return {
          kind: 'event',
          matchedKind: 'choose',
          summary: isEn
            ? `Structured · Chose @${rName}`
            : `结构化 · 选择角色 @${rName}`,
          text: ensurePeriod(
            isEn ? `${actorToken} chose @${rName}` : `${actorToken}选择了@${rName}`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: [],
          payload: { logIcons: ['choose'] },
          shorthandMeta: {
            kind: 'choose-role',
            actorId: actor.id,
            roleId: role.id,
          },
        }
      }
    }

    // 5. Direct Learn
    const learnMatch = rest.match(/^(?:得知了?|看到|查验|learned|learnt|learn|saw)\s*(.+)$/i)
    if (learnMatch) {
      const { clause, targetIds, learnMeta } = parseLearnClauseBody(
        learnMatch[1]!,
        playerResolver,
        roleResolver,
        locale,
      )
      return {
        kind: 'event',
        matchedKind: 'learn',
        summary: isEn ? 'Structured · Learned Info' : '结构化 · 得知信息',
        text: ensurePeriod(
          isEn ? `${actorToken} ${clause}` : `${actorToken}${clause}`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: targetIds,
        payload: { logIcons: ['learn'] },
        ...(learnMeta
          ? {
              shorthandMeta: {
                kind: 'learn',
                actorId: actor.id,
                learn: learnMeta,
              },
            }
          : {}),
      }
    }

    // 6. Execution / Death / Revive / No-Death
    if (/^(?:被处决了?|死于处决了?|处决了?|(?:was\s+)?executed)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: isEn ? 'Status Sync · Executed' : '状态同步 · 被处决',
        text: ensurePeriod(
          isEn ? `${actorToken} was executed` : `${actorToken}被处决了`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['nominate-execute'] },
        shorthandMeta: {
          kind: 'executed-simple',
          actorId: actor.id,
        },
      }
    }
    if (/^(?:死亡了?|死了|死|died|dead)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: isEn ? 'Status Sync · Died' : '状态同步 · 死亡',
        text: ensurePeriod(
          isEn ? `${actorToken} died` : `${actorToken}死亡了`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['death-revive'] },
        shorthandMeta: {
          kind: 'death-revive',
          actorId: actor.id,
          categoryId: 'death',
          optionId: 'died',
        },
      }
    }
    if (/^(?:复活了?|复活|活了|活|(?:was\s+)?(?:resurrected|revived))$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: isEn ? 'Status Sync · Resurrected' : '状态同步 · 复活',
        text: ensurePeriod(
          isEn ? `${actorToken} was resurrected` : `${actorToken}复活了`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['death-revive'] },
        shorthandMeta: {
          kind: 'death-revive',
          actorId: actor.id,
          categoryId: 'revive',
          optionId: 'revived',
        },
      }
    }
    if (/^(?:不会死亡|免死|没有死亡|did\s*not\s*die|didn'?t\s*die|survived)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: isEn ? 'Structured · Did Not Die' : '结构化 · 不会死亡',
        text: ensurePeriod(
          isEn ? `${actorToken} did not die` : `${actorToken}不会死亡`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['death-revive'] },
        shorthandMeta: {
          kind: 'death-revive',
          actorId: actor.id,
          categoryId: 'no-death',
          optionId: 'no-death',
        },
      }
    }

    // 7. Status Anomaly / Recovery
    if (/^(?:中毒了?|毒|(?:became\s+|is\s+)?poisoned|poison)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: isEn ? 'Status Sync · Poisoned' : '状态同步 · 中毒',
        text: ensurePeriod(
          isEn ? `${actorToken} became poisoned` : `${actorToken}中毒了`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['poison-drunk'] },
        shorthandMeta: {
          kind: 'status',
          actorId: actor.id,
          optionId: 'poisoned',
        },
      }
    }
    if (/^(?:醉酒了?|醉了|醉|(?:became\s+|is\s+)?drunk)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: isEn ? 'Status Sync · Drunk' : '状态同步 · 醉酒',
        text: ensurePeriod(
          isEn ? `${actorToken} became drunk` : `${actorToken}醉酒了`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['poison-drunk'] },
        shorthandMeta: {
          kind: 'status',
          actorId: actor.id,
          optionId: 'drunk',
        },
      }
    }
    if (/^(?:疯狂了?|疯了|疯|(?:became\s+|is\s+)?mad)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: isEn ? 'Status Sync · Mad' : '状态同步 · 疯狂',
        text: ensurePeriod(
          isEn ? `${actorToken} became mad` : `${actorToken}疯狂了`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['mad'] },
        shorthandMeta: {
          kind: 'status',
          actorId: actor.id,
          optionId: 'mad',
        },
      }
    }
    if (/^(?:恢复健康|解除中毒|解毒|不再中毒|recovered?\s*(?:from\s*)?poison(?:ing)?|unpoison(?:ed)?|cured)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: isEn ? 'Status Sync · Recovered from Poison' : '状态同步 · 解除中毒',
        text: ensurePeriod(
          isEn
            ? `${actorToken} is no longer poisoned`
            : `${actorToken}恢复健康了（不再中毒）`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['poison-drunk'] },
        shorthandMeta: {
          kind: 'status',
          actorId: actor.id,
          optionId: 'recover-poison',
        },
      }
    }
    if (/^(?:恢复清醒|解除醉酒|解醉|不再醉酒|酒醒|recovered?\s*(?:from\s*)?drunk(?:enness)?|sober(?:ed)?(?:\s*up)?)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: isEn ? 'Status Sync · Sobered Up' : '状态同步 · 解除醉酒',
        text: ensurePeriod(
          isEn ? `${actorToken} sobered up` : `${actorToken}恢复清醒了（不再醉酒）`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['poison-drunk'] },
        shorthandMeta: {
          kind: 'status',
          actorId: actor.id,
          optionId: 'recover-drunk',
        },
      }
    }
    if (/^(?:恢复正常|解除疯狂|解疯|不再疯狂|recovered?\s*(?:from\s*)?mad(?:ness)?|no\s*longer\s*mad)$/i.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: isEn ? 'Status Sync · No Longer Mad' : '状态同步 · 解除疯狂',
        text: ensurePeriod(
          isEn
            ? `${actorToken} is no longer mad`
            : `${actorToken}恢复正常了（不再疯狂）`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['mad'] },
        shorthandMeta: {
          kind: 'status',
          actorId: actor.id,
          optionId: 'recover-mad',
        },
      }
    }

    // 8. Claim Role
    const claimMatch = rest.match(
      /^(?:声称自己是|声称|自称是?|跳|claimed\s+to\s+be|claimed|claims?)\s*(.+)$/i,
    )
    if (claimMatch) {
      const targetClaim = claimMatch[1]!.trim()
      const role = roleResolver.resolveExactOrLeading(targetClaim)
      const isExactRole = Boolean(
        role && roleResolver.isExactMatch(targetClaim, role),
      )
      const rName = role ? roleResolver.displayName(role) : ''
      const claimPart = isExactRole
        ? `@${rName}`
        : replaceMentionsForFallback(targetClaim, playerResolver, roleResolver)
      return {
        kind: 'event',
        matchedKind: 'claim',
        summary: isEn
          ? isExactRole
            ? `Timeline Sync · Claimed @${rName}`
            : 'Structured · Claimed Role'
          : isExactRole
            ? `时间线同步 · 声称 @${rName}`
            : '结构化 · 声称角色',
        text: ensurePeriod(
          isEn
            ? `${actorToken} claimed to be ${claimPart}`
            : `${actorToken}声称自己是${claimPart}`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['claim-role'] },
        shorthandMeta: {
          kind: 'claim',
          actorId: actor.id,
          ...(isExactRole && role ? { roleId: role.id } : { customText: claimPart }),
        },
      }
    }

    // 9. Role / Alignment Change & Gain Ability
    const alignMatch = rest.match(
      /^(?:转为|转成|变为|变成|现在是|转|turned(?:\s+into)?|became|is\s+now)\s*(善良|邪恶|善良阵营|邪恶阵营|good(?:\s+team)?|evil(?:\s+team)?)$/i,
    )
    if (alignMatch) {
      const rawAlign = alignMatch[1]!.toLowerCase()
      const isEvil = rawAlign.startsWith('邪恶') || rawAlign.startsWith('evil')
      const label = isEn
        ? isEvil
          ? 'Evil'
          : 'Good'
        : isEvil
          ? '邪恶阵营'
          : '善良阵营'
      return {
        kind: 'event',
        matchedKind: 'alignment-change',
        summary: isEn
          ? `Timeline Sync · Turned ${label}`
          : `时间线同步 · 阵营变为${label}`,
        text: ensurePeriod(
          isEn
            ? `${actorToken} became ${label}`
            : `${actorToken}现在是${label}`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['role-change'] },
        shorthandMeta: {
          kind: 'alignment-change',
          actorId: actor.id,
          alignment: isEvil ? 'evil' : 'good',
        },
      }
    }

    const roleChangeMatch = rest.match(
      /^(?:变成了?|变为|转变为|现在是|变|became(?:\s+a|\s+an)?|turned\s+into|is\s+now)\s*(.+)$/i,
    )
    if (roleChangeMatch) {
      const targetRoleRaw = roleChangeMatch[1]!.trim()
      const perceivedMatch = targetRoleRaw.match(
        /^(.+?)\s*[（(]\s*(?:以为自己是|以为自己|以为|thinks?\s+they\s+are|thinks?\s+s?he\s+is|thinks?)\s*(.+?)\s*[）)]$/i,
      )
      if (perceivedMatch) {
        const realRaw = perceivedMatch[1]!.trim()
        const percRaw = perceivedMatch[2]!.trim()
        const realRole = roleResolver.resolveExactOrLeading(realRaw)
        const percRole = roleResolver.resolveExactOrLeading(percRaw)
        if (
          realRole &&
          percRole &&
          roleResolver.isExactMatch(realRaw, realRole) &&
          roleResolver.isExactMatch(percRaw, percRole)
        ) {
          const realName = roleResolver.displayName(realRole)
          const percName = roleResolver.displayName(percRole)
          return {
            kind: 'event',
            matchedKind: 'role-change',
            summary: isEn
              ? `Timeline Sync · Became @${realName} (thinks @${percName})`
              : `时间线同步 · 变为 @${realName}（以为 @${percName}）`,
            text: ensurePeriod(
              isEn
                ? `${actorToken} became @${realName} (thinks they are @${percName})`
                : `${actorToken}现在是@${realName}（以为自己是@${percName}）`,
              locale,
            ),
            actorPlayerIds: [actor.id],
            targetPlayerIds: [],
            payload: { logIcons: ['role-change'] },
            shorthandMeta: {
              kind: 'role-change',
              actorId: actor.id,
              roleId: percRole.id,
              overrideRoleId: realRole.id,
            },
          }
        }
      }
      const role = roleResolver.resolveExactOrLeading(targetRoleRaw)
      if (role && roleResolver.isExactMatch(targetRoleRaw, role)) {
        const rName = roleResolver.displayName(role)
        return {
          kind: 'event',
          matchedKind: 'role-change',
          summary: isEn
            ? `Timeline Sync · Became @${rName}`
            : `时间线同步 · 角色变为 @${rName}`,
          text: ensurePeriod(
            isEn ? `${actorToken} became @${rName}` : `${actorToken}现在是@${rName}`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: [],
          payload: { logIcons: ['role-change'] },
          shorthandMeta: {
            kind: 'role-change',
            actorId: actor.id,
            roleId: role.id,
          },
        }
      }
    }

    if (
      /^(?:失去了?(?:所有|全部)额外(?:的)?能力|lost\s+all\s+(?:gained|extra)\s+abilities)$/i.test(
        rest,
      )
    ) {
      return {
        kind: 'event',
        matchedKind: 'lose-ability',
        summary: isEn
          ? 'Timeline Sync · Lost all gained abilities'
          : '时间线同步 · 失去所有额外能力',
        text: ensurePeriod(
          isEn
            ? `${actorToken} lost all gained abilities`
            : `${actorToken}失去了所有额外能力`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['gain-ability'] },
        shorthandMeta: { kind: 'lose-ability', actorId: actor.id, mode: 'all-gained' },
      }
    }

    if (
      /^(?:失能|失去了?自身(?:的)?能力|lost\s+(?:their\s+)?own\s+ability)$/i.test(rest)
    ) {
      return {
        kind: 'event',
        matchedKind: 'lose-ability',
        summary: isEn
          ? 'Timeline Sync · Lost own ability'
          : '时间线同步 · 失去自身能力（暗置主夜序）',
        text: ensurePeriod(
          isEn
            ? `${actorToken} lost their own ability`
            : `${actorToken}失去了自身能力`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['gain-ability'] },
        shorthandMeta: { kind: 'lose-ability', actorId: actor.id, mode: 'own' },
      }
    }

    if (
      /^(?:恢复(?:自身)?(?:的)?能力|重新获得(?:自身)?(?:的)?能力|(?:regained|restored)\s+(?:their\s+)?own\s+ability)$/i.test(
        rest,
      )
    ) {
      return {
        kind: 'event',
        matchedKind: 'lose-ability',
        summary: isEn
          ? 'Timeline Sync · Regained own ability'
          : '时间线同步 · 恢复自身能力',
        text: ensurePeriod(
          isEn
            ? `${actorToken} regained their own ability`
            : `${actorToken}恢复了自身能力`,
          locale,
        ),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['gain-ability'] },
        shorthandMeta: { kind: 'lose-ability', actorId: actor.id, mode: 'restore-own' },
      }
    }

    const loseMatch = rest.match(
      /^(?:失去了?|lost(?:\s+the)?)\s*(.+?)(?:的能力|能力|(?:'s|’s)?\s+ability)?$/i,
    )
    if (loseMatch) {
      const loseRaw = loseMatch[1]!.trim()
      const role = roleResolver.resolveExactOrLeading(loseRaw)
      if (role && roleResolver.isExactMatch(loseRaw, role)) {
        const rName = roleResolver.displayName(role)
        return {
          kind: 'event',
          matchedKind: 'lose-ability',
          summary: isEn
            ? `Timeline Sync · Lost @${rName} ability`
            : `时间线同步 · 失去 @${rName} 能力`,
          text: ensurePeriod(
            isEn
              ? `${actorToken} lost the @${rName} ability`
              : `${actorToken}失去了@${rName}的能力`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: [],
          payload: { logIcons: ['gain-ability'] },
          shorthandMeta: {
            kind: 'lose-ability',
            actorId: actor.id,
            mode: 'role',
            roleId: role.id,
          },
        }
      }
    }

    const gainMatch = rest.match(
      /^(?:获得了?|获能|gained(?:\s+the)?)\s*(.+?)(?:的能力|能力|(?:'s|’s)?\s+ability)?$/i,
    )
    if (gainMatch) {
      const gainRaw = gainMatch[1]!.trim()
      const role = roleResolver.resolveExactOrLeading(gainRaw)
      if (role && roleResolver.isExactMatch(gainRaw, role)) {
        const rName = roleResolver.displayName(role)
        return {
          kind: 'event',
          matchedKind: 'gain-ability',
          summary: isEn
            ? `Timeline Sync · Gained @${rName} ability`
            : `时间线同步 · 获得 @${rName} 能力`,
          text: ensurePeriod(
            isEn
              ? `${actorToken} gained the @${rName} ability`
              : `${actorToken}获得了@${rName}的能力`,
            locale,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: [],
          payload: { logIcons: ['gain-ability'] },
          shorthandMeta: {
            kind: 'gain-ability',
            actorId: actor.id,
            roleId: role.id,
          },
        }
      }
    }
    void sep
  }

  // 10. Graceful custom-text fallback (never blocks input)
  const fallbackText = ensurePeriod(
    replaceMentionsForFallback(normalized, playerResolver, roleResolver),
    locale,
  )
  return {
    kind: 'event',
    matchedKind: 'custom-fallback',
    summary: isEn ? 'Custom Log Entry' : '自定义文本写入',
    text: fallbackText,
    actorPlayerIds: [],
    targetPlayerIds: [],
    payload: { logIcons: ['custom'] },
  }
}
