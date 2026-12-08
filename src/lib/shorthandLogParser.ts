import type { Match, Player, RoleDef, StatusPatch } from '@/domain'
import { playerMentionToken } from './customTextCompose'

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
      effect?: 'target-poisoned' | 'target-drunk' | 'target-died' | 'target-revived'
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

function ensurePeriod(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  return /[。.!！？?…]$/.test(trimmed) ? trimmed : `${trimmed}。`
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

/** Parse a 1-based seat number (`3`, `3号`, `#3`, `三号`, `十二号`). */
function parseSeatNumber(
  token: string,
  options: { allowBareChineseSingle?: boolean } = {},
): number | null {
  let s = token.trim()
  if (!s) return null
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
    if (token.startsWith('&')) {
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
      .split(/[\s,，、/]+|(?:和|与|以及|跟)/)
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

function buildRoleResolver(roles: readonly RoleDef[]) {
  const byNameLen = roles
    .slice()
    .filter((r) => r.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length)

  function resolveExactOrLeading(raw: string): RoleDef | null {
    const cleaned = raw.trim().replace(/^@/, '').trim()
    if (!cleaned) return null
    const exact = byNameLen.find((r) => r.name === cleaned)
    if (exact) return exact
    return byNameLen.find((r) => cleaned.startsWith(r.name)) ?? null
  }

  function resolveManyRoles(raw: string): RoleDef[] | null {
    const parts = raw
      .split(/[\s,，、/]+|(?:和|与|以及)/)
      .map((s) => s.trim().replace(/^@/, '').trim())
      .filter(Boolean)
    if (parts.length === 0) return null
    const found: RoleDef[] = []
    for (const p of parts) {
      const exact = byNameLen.find((r) => r.name === p)
      if (!exact) return null
      if (!found.some((x) => x.id === exact.id)) found.push(exact)
    }
    return found.length > 0 ? found : null
  }

  return { byNameLen, resolveExactOrLeading, resolveManyRoles }
}

/**
 * Consume a leading player expression (e.g. `3`, `3号`, `三号`, `&小明`, `小明`)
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

  const nameSource = trimmed.startsWith('&') ? trimmed.slice(1) : trimmed
  for (const p of resolver.byNameLen) {
    if (p.name && nameSource.startsWith(p.name)) {
      return {
        player: p,
        rest: nameSource.slice(p.name.length).trim(),
      }
    }
  }

  return null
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

  // 2. `&玩家名` -> `@#id`
  for (const p of players.byNameLen) {
    if (!p.name) continue
    out = out.split(`&${p.name}`).join(playerMentionToken(p.id))
  }

  // 3. Ensure plain script role names prefixed with `@` stay `@roleName`
  for (const r of roles.byNameLen) {
    if (!r.name || out.includes(`@${r.name}`)) continue
    // Only auto-tag role names if prefixed by `&`/`@` or standalone phrase? Leave plain words safe unless `@role` was typed.
  }

  return out
}

function parseLearnClauseBody(
  bodyRaw: string,
  playerResolver: ReturnType<typeof buildPlayerResolver>,
  roleResolver: ReturnType<typeof buildRoleResolver>,
): { clause: string; targetIds: string[]; learnMeta?: ShorthandLearnMeta } {
  const body = bodyRaw.replace(/^[了:：\s]+/, '').trim()
  if (!body) {
    return { clause: '得知了信息', targetIds: [] }
  }

  // Yes / No
  if (/^(?:是|有|对|yes)$/i.test(body)) {
    return {
      clause: '得知了：「是」',
      targetIds: [],
      learnMeta: { kind: 'yes-no', yesNo: 'yes' },
    }
  }
  if (/^(?:否|没有|无|非|不|不是|no)$/i.test(body)) {
    return {
      clause: '得知了：「否」',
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
          clause: `得知了一个数字：${num}`,
          targetIds: [],
          learnMeta: {
            kind: 'number',
            numberValue: String(num),
            numberSuffix: '',
          },
        }
      }
      // Check if trailing unit is actually a target player + role (rare when space-separated, e.g. `1 2 洗衣妇`)
      const unitParts = unit.split(/\s+/)
      if (unitParts.length >= 2 && num >= 1) {
        const p1 = playerResolver.bySeat.get(num)
        const p2 = playerResolver.resolveOne(unitParts[0]!, {
          allowBareChineseSingle: true,
        })
        const role = roleResolver.resolveExactOrLeading(unitParts.slice(1).join(' '))
        if (p1 && p2 && role) {
          return {
            clause: `得知了：${playerMentionToken(p1.id)}和${playerMentionToken(p2.id)}之一是@${role.name}`,
            targetIds: [p1.id, p2.id],
            learnMeta: {
              kind: 'two-players-role',
              targetIds: [p1.id, p2.id],
              roleId: role.id,
            },
          }
        }
      }
      // Single player + role e.g. `5 洗衣妇` -> only if `unit` is a role and no `号` was omitted unintentionally?
      // Wait: if someone types `4 得知 5 洗衣妇`, `5` is `num` and `洗衣妇` is `unit`!
      const maybePlayer = playerResolver.bySeat.get(num)
      const maybeRole = roleResolver.resolveExactOrLeading(
        unit.replace(/^是\s*/, ''),
      )
      if (maybePlayer && maybeRole && maybeRole.name === unit.replace(/^是\s*/, '').trim()) {
        return {
          clause: `得知了：${playerMentionToken(maybePlayer.id)}是@${maybeRole.name}`,
          targetIds: [maybePlayer.id],
          learnMeta: {
            kind: 'player-is-role',
            targetId: maybePlayer.id,
            roleId: maybeRole.id,
          },
        }
      }
      return {
        clause: `得知了：${num}${unit}`,
        targetIds: [],
        learnMeta: {
          kind: 'number',
          numberValue: String(num),
          numberSuffix: unit,
        },
      }
    }
  }

  // `X 是 角色` / `X号是洗衣妇` / `X 善良`
  const leadPlayer = consumeLeadingPlayer(body, playerResolver)
  if (leadPlayer) {
    const rest = leadPlayer.rest.replace(/^(?:和|与)\s*/, '').trim()
    const secondPlayer = rest ? consumeLeadingPlayer(rest, playerResolver) : null
    if (secondPlayer) {
      const afterSecond = secondPlayer.rest
        .replace(/^(?:之一|中有人|之中有)?(?:是|为)?\s*/, '')
        .trim()
      const role = roleResolver.resolveExactOrLeading(afterSecond)
      if (role) {
        return {
          clause: `得知了：${playerMentionToken(leadPlayer.player.id)}和${playerMentionToken(secondPlayer.player.id)}之一是@${role.name}`,
          targetIds: [leadPlayer.player.id, secondPlayer.player.id],
          learnMeta: {
            kind: 'two-players-role',
            targetIds: [leadPlayer.player.id, secondPlayer.player.id],
            roleId: role.id,
          },
        }
      }
    }

    const cleanAfterLead = leadPlayer.rest.replace(/^(?:是|为)\s*/, '').trim()
    if (/^(?:善良|好人)(?:阵营)?$/.test(cleanAfterLead)) {
      return {
        clause: `得知了：${playerMentionToken(leadPlayer.player.id)}是善良阵营`,
        targetIds: [leadPlayer.player.id],
        learnMeta: {
          kind: 'alignment',
          targetId: leadPlayer.player.id,
          alignment: 'good',
        },
      }
    }
    if (/^(?:邪恶|坏人)(?:阵营)?$/.test(cleanAfterLead)) {
      return {
        clause: `得知了：${playerMentionToken(leadPlayer.player.id)}是邪恶阵营`,
        targetIds: [leadPlayer.player.id],
        learnMeta: {
          kind: 'alignment',
          targetId: leadPlayer.player.id,
          alignment: 'evil',
        },
      }
    }
    const role = roleResolver.resolveExactOrLeading(cleanAfterLead)
    if (role && role.name === cleanAfterLead.replace(/^@/, '').trim()) {
      return {
        clause: `得知了：${playerMentionToken(leadPlayer.player.id)}是@${role.name}`,
        targetIds: [leadPlayer.player.id],
        learnMeta: {
          kind: 'player-is-role',
          targetId: leadPlayer.player.id,
          roleId: role.id,
        },
      }
    }
  }

  // Multi-role or single role: `得知 洗衣妇` / `得知 厨师 调查员`
  const manyRoles = roleResolver.resolveManyRoles(body)
  if (manyRoles) {
    return {
      clause: `得知了：${manyRoles.map((r) => `@${r.name}`).join('、')}`,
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
    return {
      clause: `得知了：${manyPlayers.map((p) => playerMentionToken(p.id)).join('、')}`,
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
    clause: `得知了：${customResolved}`,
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
  } = {},
): ShorthandParseResult | null {
  const normalized = normalizeInput(rawInput)
  if (!normalized) return null

  const voterMode = options.nominateVoterMode ?? 'none'
  const playerResolver = buildPlayerResolver(match.players)
  const roleResolver = buildRoleResolver(match.script.roles)

  // 1. Slash / direct quick commands
  if (/^\/?(?:昨夜(?:死活|死亡|情况)?|平安夜)$/.test(normalized)) {
    return {
      kind: 'command',
      command: 'last-night-death-revive',
      summary: '快捷生成：昨夜死活汇报',
    }
  }
  if (/^\/?(?:今日投票(?:统计)?|投票统计)$/.test(normalized)) {
    return {
      kind: 'command',
      command: 'today-votes',
      summary: '快捷打开：今日投票统计',
    }
  }
  if (/^\/?(?:下一阶段|进入下一阶段|切阶段)$/.test(normalized)) {
    return {
      kind: 'command',
      command: 'advance-phase',
      summary: '快捷执行：进入下一阶段',
    }
  }

  const lead = consumeLeadingPlayer(normalized, playerResolver)
  if (lead) {
    const actor = lead.player
    const actorToken = playerMentionToken(actor.id)
    const rest = lead.rest

    // 2. Nomination (+ optional votes + optional voters)
    const nomMatch = rest.match(
      /^(?:提名了?|提)\s*(.+?)(?:\s*[，,]?\s*(-?\d+|[零〇一二两三四五六七八九十]{1,3})\s*票(?:\s*[，,;；:：\s]*(.*))?)?$/,
    )
    if (nomMatch) {
      const rawTarget = nomMatch[1]!.trim()
      const rawVotes = nomMatch[2]
      const rawVoters = nomMatch[3]?.trim() ?? ''

      const isStoryteller = /^(?:说书人|st)$/i.test(rawTarget)
      const targetPlayer = isStoryteller
        ? null
        : playerResolver.resolveOne(rawTarget, { allowBareChineseSingle: true })

      if (isStoryteller || targetPlayer) {
        const parsedVotes = rawVotes ? parseGeneralInteger(rawVotes) : null
        const targetToken = isStoryteller
          ? '说书人'
          : playerMentionToken(targetPlayer!.id)
        const targetIds = targetPlayer ? [targetPlayer.id] : []

        if (parsedVotes === null && !rawVotes) {
          return {
            kind: 'event',
            matchedKind: 'nominate',
            summary: '结构化 · 提名',
            text: ensurePeriod(`${actorToken}提名了${targetToken}`),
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
          const text = showVotersInText
            ? ensurePeriod(
                `${actorToken}提名了${targetToken}（${votes}票，投票：${voterTokens.join('、')}）`,
              )
            : ensurePeriod(`${actorToken}提名了${targetToken}（${votes}票）`)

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
            summary:
              voterIds.length > 0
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

    // 3. Choose + Learn combo (`3 选 5 7 得知 1` / `3 选 5 7 是`)
    const chooseLearnMatch = rest.match(
      /^(?:选择了?|选)\s+(.+?)(?:\s*[，,]?\s*(?:得知了?|得知|结果是?)\s*(.+)|\s+(是|有|否|没有|无))$/,
    )
    if (chooseLearnMatch) {
      const targets = playerResolver.resolveMany(chooseLearnMatch[1]!)
      const learnRaw = (chooseLearnMatch[2] ?? chooseLearnMatch[3] ?? '').trim()
      if (targets && targets.length > 0 && learnRaw) {
        const { clause, targetIds: extraTargets, learnMeta } = parseLearnClauseBody(
          learnRaw,
          playerResolver,
          roleResolver,
        )
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const combinedTargets = Array.from(
          new Set([...targets.map((p) => p.id), ...extraTargets]),
        )
        const chooseSnippet = `${actorToken}选择了${targetTokens.join('、')}`
        return {
          kind: 'event',
          matchedKind: 'choose-learn',
          summary: '结构化 · 选择并得知',
          text: ensurePeriod(`${chooseSnippet}，${clause}`),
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
    const poisonVerbMatch = rest.match(/^(?:下毒了?|毒死了?|毒)\s+(.+)$/)
    if (poisonVerbMatch) {
      const targets = playerResolver.resolveMany(poisonVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: '结构化 · 选择并下毒',
          text: ensurePeriod(
            `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}中毒了`,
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

    const killVerbMatch = rest.match(/^(?:击杀了?|杀了?|杀)\s+(.+)$/)
    if (killVerbMatch) {
      const targets = playerResolver.resolveMany(killVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: '结构化 · 选择并击杀',
          text: ensurePeriod(
            `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}死亡了`,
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

    const drunkVerbMatch = rest.match(/^(?:使.+?醉酒|醉了?|醉)\s+(.+)$/)
    if (drunkVerbMatch) {
      const targets = playerResolver.resolveMany(drunkVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: '结构化 · 选择并醉酒',
          text: ensurePeriod(
            `${actorToken}选择了${targetTokens.join('、')}，${targetTokens.join('、')}醉酒了`,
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

    const protectVerbMatch = rest.match(/^(?:保护了?|守护了?|护)\s+(.+)$/)
    if (protectVerbMatch) {
      const targets = playerResolver.resolveMany(protectVerbMatch[1]!)
      if (targets && targets.length > 0) {
        const targetTokens = targets.map((p) => playerMentionToken(p.id))
        const targetIds = targets.map((p) => p.id)
        return {
          kind: 'event',
          matchedKind: 'choose-effect',
          summary: '结构化 · 保护目标',
          text: ensurePeriod(
            `${actorToken}选择了${targetTokens.join('、')}（保护）`,
          ),
          actorPlayerIds: [actor.id],
          targetPlayerIds: targetIds,
          payload: { logIcons: ['choose'] },
          shorthandMeta: {
            kind: 'choose-players',
            actorId: actor.id,
            targetIds,
            note: '（保护）',
          },
        }
      }
    }

    const chooseMatch = rest.match(/^(?:选择了?|选)\s*(.+)$/)
    if (chooseMatch) {
      const rawBody = chooseMatch[1]!.trim()
      if (/^(?:无|无人|没有|不选)$/.test(rawBody)) {
        return {
          kind: 'event',
          matchedKind: 'choose',
          summary: '结构化 · 未选择目标',
          text: ensurePeriod(`${actorToken}没有选择任何玩家`),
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
          summary: `结构化 · 选择 ${targets.length} 名玩家`,
          text: ensurePeriod(`${actorToken}选择了${targetTokens.join('、')}`),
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
      if (role && role.name === rawBody.replace(/^@/, '').trim()) {
        return {
          kind: 'event',
          matchedKind: 'choose',
          summary: `结构化 · 选择角色 @${role.name}`,
          text: ensurePeriod(`${actorToken}选择了@${role.name}`),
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
    const learnMatch = rest.match(/^(?:得知了?|看到|查验)\s*(.+)$/)
    if (learnMatch) {
      const { clause, targetIds, learnMeta } = parseLearnClauseBody(
        learnMatch[1]!,
        playerResolver,
        roleResolver,
      )
      return {
        kind: 'event',
        matchedKind: 'learn',
        summary: '结构化 · 得知信息',
        text: ensurePeriod(`${actorToken}${clause}`),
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
    if (/^(?:被处决了?|死于处决了?|处决了?)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: '状态同步 · 被处决',
        text: ensurePeriod(`${actorToken}被处决了`),
        actorPlayerIds: [actor.id],
        targetPlayerIds: [],
        payload: { logIcons: ['nominate-execute'] },
        shorthandMeta: {
          kind: 'executed-simple',
          actorId: actor.id,
        },
      }
    }
    if (/^(?:死亡了?|死了|死)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: '状态同步 · 死亡',
        text: ensurePeriod(`${actorToken}死亡了`),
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
    if (/^(?:复活了?|复活|活了|活)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: '状态同步 · 复活',
        text: ensurePeriod(`${actorToken}复活了`),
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
    if (/^(?:不会死亡|免死|没有死亡)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'death-revive',
        summary: '结构化 · 不会死亡',
        text: ensurePeriod(`${actorToken}不会死亡`),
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
    if (/^(?:中毒了?|毒)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: '状态同步 · 中毒',
        text: ensurePeriod(`${actorToken}中毒了`),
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
    if (/^(?:醉酒了?|醉了|醉)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: '状态同步 · 醉酒',
        text: ensurePeriod(`${actorToken}醉酒了`),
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
    if (/^(?:疯狂了?|疯了|疯)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: '状态同步 · 疯狂',
        text: ensurePeriod(`${actorToken}疯狂了`),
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
    if (/^(?:恢复健康|解除中毒|解毒|不再中毒)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: '状态同步 · 解除中毒',
        text: ensurePeriod(`${actorToken}恢复健康了（不再中毒）`),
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
    if (/^(?:恢复清醒|解除醉酒|解醉|不再醉酒|酒醒)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: '状态同步 · 解除醉酒',
        text: ensurePeriod(`${actorToken}恢复清醒了（不再醉酒）`),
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
    if (/^(?:恢复正常|解除疯狂|解疯|不再疯狂)$/.test(rest)) {
      return {
        kind: 'event',
        matchedKind: 'status',
        summary: '状态同步 · 解除疯狂',
        text: ensurePeriod(`${actorToken}恢复正常了（不再疯狂）`),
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
    const claimMatch = rest.match(/^(?:声称自己是|声称|自称是?|跳)\s*(.+)$/)
    if (claimMatch) {
      const targetClaim = claimMatch[1]!.trim()
      const role = roleResolver.resolveExactOrLeading(targetClaim)
      const isExactRole = Boolean(
        role && role.name === targetClaim.replace(/^@/, '').trim(),
      )
      const claimPart = isExactRole
        ? `@${role!.name}`
        : replaceMentionsForFallback(targetClaim, playerResolver, roleResolver)
      return {
        kind: 'event',
        matchedKind: 'claim',
        summary: isExactRole ? `时间线同步 · 声称 @${role!.name}` : '结构化 · 声称角色',
        text: ensurePeriod(`${actorToken}声称自己是${claimPart}`),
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
      /^(?:转为|转成|变为|变成|现在是|转)\s*(善良|邪恶|善良阵营|邪恶阵营)$/,
    )
    if (alignMatch) {
      const isEvil = alignMatch[1]!.startsWith('邪恶')
      const label = isEvil ? '邪恶阵营' : '善良阵营'
      return {
        kind: 'event',
        matchedKind: 'alignment-change',
        summary: `时间线同步 · 阵营变为${label}`,
        text: ensurePeriod(`${actorToken}现在是${label}`),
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
      /^(?:变成了?|变为|转变为|现在是|变)\s*(.+)$/,
    )
    if (roleChangeMatch) {
      const targetRoleRaw = roleChangeMatch[1]!.trim()
      const role = roleResolver.resolveExactOrLeading(targetRoleRaw)
      if (role && role.name === targetRoleRaw.replace(/^@/, '').trim()) {
        return {
          kind: 'event',
          matchedKind: 'role-change',
          summary: `时间线同步 · 角色变为 @${role.name}`,
          text: ensurePeriod(`${actorToken}现在是@${role.name}`),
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

    const gainMatch = rest.match(
      /^(?:获得了?|获能)\s*(.+?)(?:的能力|能力)?$/,
    )
    if (gainMatch) {
      const gainRaw = gainMatch[1]!.trim()
      const role = roleResolver.resolveExactOrLeading(gainRaw)
      if (role && role.name === gainRaw.replace(/^@/, '').trim()) {
        return {
          kind: 'event',
          matchedKind: 'gain-ability',
          summary: `时间线同步 · 获得 @${role.name} 能力`,
          text: ensurePeriod(`${actorToken}获得了@${role.name}的能力`),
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
  }

  // 10. Graceful custom-text fallback (never blocks input)
  const fallbackText = ensurePeriod(
    replaceMentionsForFallback(normalized, playerResolver, roleResolver),
  )
  return {
    kind: 'event',
    matchedKind: 'custom-fallback',
    summary: '自定义文本写入',
    text: fallbackText,
    actorPlayerIds: [],
    targetPlayerIds: [],
    payload: { logIcons: ['custom'] },
  }
}
