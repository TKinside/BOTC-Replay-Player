import { stripTextColorMarkup } from './customTextCompose'

export type StructuredListKind = 'role-change' | 'guess-pair' | 'ability-list'

export interface StructuredListRow {
  /** Left column text (preserves raw `@#playerId` / `@@roleId` / `@角色名` tokens). */
  leftText: string
  /** Middle column connector/verb (e.g. `现在是`, `变为`, `是`, `→`, `as`, `is now`, `：`). */
  connectorText: string
  /** Right column text (preserves raw tokens and alignment/role descriptions). */
  rightText: string
}

export interface StructuredListLayout {
  kind: StructuredListKind
  /** Optional leading intro clause (e.g. `@#p1首夜指派爪牙：` or `@#p1公开杂耍猜测：`). */
  headerText?: string
  /** Two or more homogeneous rows aligned on a 3-column vertical grid. */
  rows: StructuredListRow[]
  /** Optional trailing summary/conclusion (e.g. `猜测全部正确，善良阵营获胜。`). */
  footerText?: string
}

const ROLE_OR_ALIGNMENT_HINT_RE =
  /@@|@[^\s#]|善良|邪恶|阵营|好人|坏人|恶魔|爪牙|镇民|外来者|旅行者|\b(?:evil|good|team|faction|minion|minions|demon|demons|outsider|outsiders|townsfolk|traveler|travelers|role)\b/i

const PLAYER_TOKEN_RE = /(?:@#|#|&)\S+/

const ZH_ROLE_CHANGE_RE =
  /^(.+?)\s*(现在是|变成了|变成|变为了|变为|变回了|变回|转变为|转变|转为|成为了|成为|改成了|改成)\s*(.+)$/

const EN_ROLE_CHANGE_RE =
  /^(.+?)\s+(is now|now is|became|turned into|changed role to)\s+(.+)$/i

const ARROW_PAIR_RE = /^(.+?)\s*(→|->)\s*(.+)$/

const ZH_GUESS_IDENTITY_RE =
  /^(?:恶魔|爪牙|镇民|外来者|旅行者|传奇|奇遇|善良|邪恶|善良阵营|邪恶阵营|好人|坏人)$/

const EN_GUESS_IDENTITY_RE =
  /^(?:demons?(?:\(s\))?|minions?(?:\(s\))?|townsfolk|outsiders?(?:\(s\))?|travelers?(?:\(s\))?|good(?:\s+team)?|evil(?:\s+team)?|role)$/i

const ZH_NO_EVIL_ROW_RE = /^(场上)(无)(恶魔|爪牙)$/

const ZH_NON_PLAYER_LEFT_RE =
  /^(?:今天|昨天|明天|昨晚|今晚|刚才|这|那|这里|那里|如果|因为|所以|但是|并且|而且|虽然|本局|场上共有|目前|结果|答案)/

const NARRATIVE_VERB_IN_LEFT_RE =
  /(?:选择了|死亡了|死于|复活了|中毒了|醉酒了|疯狂了|得知了|提名了|投票|处决了|杀死了|拜访了|私聊了|发动了|使用了|\b(?:chose|died|killed|executed|nominated|voted|learned|visited|poisoned|revived)\b)/i

const GUESS_HEADER_HINT_RE =
  /(?:猜测|杂耍|戏法|猜|juggled|guessed|guess)/i

const TRAILING_CONCLUSION_RE =
  /^(?:猜测(?:未完全正确|全部正确|正确|错误)|善良阵营获胜|邪恶阵营获胜|未触发|游戏继续|结算完成|得知(?:了)?|得到(?:了)?|获得(?:了)?|结果(?:为|是)?|判定(?:为|是)?|guess\s+was\s+(?:not\s+exact|exact)|good\s+team\s+wins|evil\s+team\s+wins|learn(?:ed)?\b|received\b|result\b)/i

const ABILITY_ROW_RE = /^((?:@@[^\s：:]+|@[^：:\n]{1,36}?))\s*([：:])\s*(.+)$/

function stripTrailingSentencePunct(text: string): string {
  return text.replace(/[。.]+\s*$/, '').trim()
}

function isValidSubjectLeft(rawLeft: string, allowLooseName: boolean): boolean {
  const plain = stripTextColorMarkup(rawLeft).trim()
  if (!plain) return false
  if (/[。；;！？!?\n：:]/.test(plain)) return false
  if (NARRATIVE_VERB_IN_LEFT_RE.test(plain)) return false
  if (PLAYER_TOKEN_RE.test(plain)) {
    return plain.length <= 64
  }
  if (!allowLooseName) return false
  if (ZH_NON_PLAYER_LEFT_RE.test(plain)) return false
  // Allow compact plain player names / labels (e.g. `A`, `邻座甲`, `Player 1`)
  return plain.length <= 20
}

function parseRoleChangeRow(raw: string): StructuredListRow | null {
  const trimmed = stripTrailingSentencePunct(raw.trim())
  if (!trimmed) return null
  const plain = stripTextColorMarkup(trimmed)

  const zhMatch = trimmed.match(ZH_ROLE_CHANGE_RE)
  if (zhMatch) {
    const leftText = zhMatch[1]!.trim()
    const connectorText = zhMatch[2]!.trim()
    const rightText = zhMatch[3]!.trim()
    const plainRight = stripTextColorMarkup(rightText)
    if (
      isValidSubjectLeft(leftText, true) &&
      rightText.length > 0 &&
      ROLE_OR_ALIGNMENT_HINT_RE.test(plainRight) &&
      !/[。；;！？!?\n：:]/.test(plainRight)
    ) {
      return { leftText, connectorText, rightText }
    }
  }

  const enMatch = trimmed.match(EN_ROLE_CHANGE_RE)
  if (enMatch && /[A-Za-z]/.test(plain)) {
    const leftText = enMatch[1]!.trim()
    const connectorText = enMatch[2]!.trim()
    const rightText = enMatch[3]!.trim()
    const plainRight = stripTextColorMarkup(rightText)
    if (
      isValidSubjectLeft(leftText, true) &&
      rightText.length > 0 &&
      ROLE_OR_ALIGNMENT_HINT_RE.test(plainRight) &&
      !/[.;!?\n：:]/.test(plainRight)
    ) {
      return { leftText, connectorText, rightText }
    }
  }

  return null
}

function isValidGuessRight(rawRight: string, hasGuessHeader: boolean): boolean {
  const plain = stripTextColorMarkup(rawRight).trim()
  if (!plain || /[，,。；;！？!?\n：:]/.test(plain)) return false
  if (/^(?:@@|@[^\s#])/.test(plain)) return true
  if (/(?:@@|@[^\s#])/.test(plain) && plain.length <= 24) return true
  if (ZH_GUESS_IDENTITY_RE.test(plain)) return true
  if (EN_GUESS_IDENTITY_RE.test(plain)) return true
  if (hasGuessHeader && plain.length <= 24 && !NARRATIVE_VERB_IN_LEFT_RE.test(plain)) {
    return true
  }
  return false
}

function parseGuessPairRow(
  raw: string,
  hasGuessHeader: boolean,
): StructuredListRow | null {
  const trimmed = stripTrailingSentencePunct(raw.trim())
  if (!trimmed) return null

  // 1. Arrow pair: `A → @洗衣妇` / `A -> @Washerwoman`
  const arrowMatch = trimmed.match(ARROW_PAIR_RE)
  if (arrowMatch) {
    const leftText = arrowMatch[1]!.trim()
    const connectorText = arrowMatch[2]!.trim()
    const rightText = arrowMatch[3]!.trim()
    if (
      isValidSubjectLeft(leftText, true) &&
      isValidGuessRight(rightText, true)
    ) {
      return { leftText, connectorText, rightText }
    }
  }

  // 2. Chinese `场上无恶魔` / `场上无爪牙` (Alsaahir partial-empty branch)
  if (hasGuessHeader) {
    const noEvil = trimmed.match(ZH_NO_EVIL_ROW_RE)
    if (noEvil) {
      return {
        leftText: noEvil[1]!,
        connectorText: noEvil[2]!,
        rightText: noEvil[3]!,
      }
    }
  }

  // 3. Chinese `是` pair: `@#p2是@洗衣妇`, `A、B是恶魔`
  const shiIdx = findStandaloneZhShiIndex(trimmed)
  if (shiIdx > 0) {
    const leftText = trimmed.slice(0, shiIdx).trim()
    const rightText = trimmed.slice(shiIdx + 1).trim()
    // Avoid stealing role-change `现在是`
    if (
      !leftText.endsWith('现在') &&
      !leftText.endsWith('不') &&
      isValidSubjectLeft(leftText, true) &&
      isValidGuessRight(rightText, hasGuessHeader)
    ) {
      return { leftText, connectorText: '是', rightText }
    }
  }

  // 4. English `as` / `is` pair: `@#p2 as @Clockmaker`, `A as Role`, `@#p2, @#p3 as Demon(s)`
  const enAsMatch = trimmed.match(/^(.+?)\s+(as|is)\s+(.+)$/i)
  if (enAsMatch) {
    const leftText = enAsMatch[1]!.trim()
    const connectorText = enAsMatch[2]!.trim()
    const rightText = enAsMatch[3]!.trim()
    const allowRight =
      connectorText.toLowerCase() === 'as'
        ? isValidGuessRight(rightText, true)
        : isValidGuessRight(rightText, hasGuessHeader)
    if (
      !/\bnow$/i.test(leftText) &&
      isValidSubjectLeft(leftText, true) &&
      allowRight
    ) {
      return { leftText, connectorText, rightText }
    }
  }

  return null
}

function findStandaloneZhShiIndex(text: string): number {
  let inColorTag = false
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '[' && text[i + 1] === '#') {
      inColorTag = true
      continue
    }
    if (inColorTag && text[i] === ']') {
      inColorTag = false
      continue
    }
    if (inColorTag) continue
    if (text[i] === '是') {
      return i
    }
  }
  return -1
}

function parseAbilityRow(raw: string): StructuredListRow | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  // Do not confuse player mention `@#p1：...` with a role ability row.
  if (trimmed.startsWith('@#')) return null
  const match = trimmed.match(ABILITY_ROW_RE)
  if (!match) return null
  const leftText = match[1]!.trim()
  const connectorText = match[2]!.trim()
  const rightText = match[3]!.trim()
  if (!leftText || !rightText) return null
  if (/[，,。；;！!？?]/.test(leftText)) return null
  return { leftText, connectorText, rightText }
}

function isLikelyConclusionChunk(chunk: string): boolean {
  const plain = stripTextColorMarkup(chunk).trim()
  if (!plain) return false
  return TRAILING_CONCLUSION_RE.test(plain)
}

function isLikelyHeaderChunk(chunk: string): boolean {
  const plain = stripTextColorMarkup(chunk).trim()
  if (!plain || plain.length > 96) return false
  if (/[：:]$/.test(plain)) return true
  return (
    /(?:选择将|选择了|选择|指派|指定|转化|转变|变更|更换|替换|能力影响|发动能力|交换了|交换|公开|猜测|杂耍|戏法|首夜|当晚|今晚|白天|宣布|决定|受.+影响|将$|\b(?:assigned|due to|publicly|juggled|guessed|swapped|used|chose|turned|changed|transformed|announced)\b)/i.test(
      plain,
    )
  )
}

function findTopLevelColonIndex(text: string): number {
  let inColorTag = false
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '[' && text[i + 1] === '#') {
      inColorTag = true
      continue
    }
    if (inColorTag && text[i] === ']') {
      inColorTag = false
      continue
    }
    if (inColorTag) continue
    if (text[i] === '：' || text[i] === ':') {
      return i
    }
  }
  return -1
}

function splitOutsideColorTags(text: string, sepRe: RegExp): string[] {
  const parts: string[] = []
  let start = 0
  let inColorTag = false
  let i = 0
  while (i < text.length) {
    if (text[i] === '[' && text[i + 1] === '#') {
      inColorTag = true
      i += 2
      continue
    }
    if (inColorTag) {
      if (text[i] === ']') inColorTag = false
      i += 1
      continue
    }
    const slice = text.slice(i)
    const match = slice.match(sepRe)
    if (match && match.index === 0) {
      parts.push(text.slice(start, i))
      i += match[0].length
      start = i
      continue
    }
    i += 1
  }
  parts.push(text.slice(start))
  return parts.map((p) => p.trim()).filter((p) => p.length > 0)
}

function mergeEnglishCommaPlayerPrefixes(chunks: readonly string[]): string[] {
  const merged: string[] = []
  let pendingPrefix = ''
  for (const chunk of chunks) {
    const candidate = pendingPrefix ? `${pendingPrefix}, ${chunk}` : chunk
    const isStandaloneItem =
      parseRoleChangeRow(candidate) !== null ||
      parseGuessPairRow(candidate, true) !== null ||
      isLikelyHeaderChunk(candidate) ||
      isLikelyConclusionChunk(candidate)
    if (
      !isStandaloneItem &&
      PLAYER_TOKEN_RE.test(chunk) &&
      !NARRATIVE_VERB_IN_LEFT_RE.test(stripTextColorMarkup(chunk))
    ) {
      pendingPrefix = candidate
      continue
    }
    merged.push(candidate)
    pendingPrefix = ''
  }
  if (pendingPrefix) {
    merged.push(pendingPrefix)
  }
  return merged
}

function tryMatchHomogeneousChunks(
  chunks: readonly string[],
  existingHeader?: string,
  separatorForFooter: string = '，',
): StructuredListLayout | null {
  if (chunks.length < 2) return null

  let startIdx = 0
  let headerText = existingHeader
  const hasGuessHintFromExisting = Boolean(
    existingHeader && GUESS_HEADER_HINT_RE.test(existingHeader),
  )

  // Peel optional leading header chunk if it does not parse as a row itself
  if (
    !headerText &&
    chunks.length >= 3 &&
    parseRoleChangeRow(chunks[0]!) === null &&
    parseGuessPairRow(chunks[0]!, false) === null &&
    isLikelyHeaderChunk(chunks[0]!)
  ) {
    headerText = chunks[0]!
    startIdx = 1
  }

  const hasGuessHint =
    hasGuessHintFromExisting ||
    Boolean(headerText && GUESS_HEADER_HINT_RE.test(headerText))

  // Peel up to 2 trailing conclusion chunks (e.g. `猜测全部正确`, `善良阵营获胜`)
  let endIdx = chunks.length
  const footerParts: string[] = []
  while (
    endIdx - startIdx > 2 &&
    footerParts.length < 2 &&
    parseRoleChangeRow(chunks[endIdx - 1]!) === null &&
    parseGuessPairRow(chunks[endIdx - 1]!, hasGuessHint) === null &&
    isLikelyConclusionChunk(chunks[endIdx - 1]!)
  ) {
    footerParts.unshift(chunks[endIdx - 1]!)
    endIdx -= 1
  }

  const bodyChunks = chunks.slice(startIdx, endIdx)
  if (bodyChunks.length < 2) return null

  const footerText =
    footerParts.length > 0 ? footerParts.join(separatorForFooter) : undefined

  // Try role-change first (more specific than `是`)
  const roleRows: StructuredListRow[] = []
  let allRoleChange = true
  for (const chunk of bodyChunks) {
    const row = parseRoleChangeRow(chunk)
    if (!row) {
      allRoleChange = false
      break
    }
    roleRows.push(row)
  }
  if (allRoleChange && roleRows.length >= 2) {
    return {
      kind: 'role-change',
      ...(headerText ? { headerText } : {}),
      rows: roleRows,
      ...(footerText ? { footerText } : {}),
    }
  }

  // Try guess-pair next
  const guessRows: StructuredListRow[] = []
  let allGuess = true
  let nonNoEvilCount = 0
  for (const chunk of bodyChunks) {
    const row = parseGuessPairRow(chunk, hasGuessHint)
    if (!row) {
      allGuess = false
      break
    }
    if (!(row.leftText === '场上' && row.connectorText === '无')) {
      nonNoEvilCount += 1
    }
    guessRows.push(row)
  }
  if (allGuess && guessRows.length >= 2 && nonNoEvilCount >= 1) {
    return {
      kind: 'guess-pair',
      ...(headerText ? { headerText } : {}),
      rows: guessRows,
      ...(footerText ? { footerText } : {}),
    }
  }

  return null
}

function tryParseMultiLine(text: string): StructuredListLayout | null {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (rawLines.length < 2) return null

  // 1. Multi-line role ability list (`@角色：能力` / `@@roleId：能力`)
  {
    let abilityStart = 0
    let abilityHeader: string | undefined
    if (
      rawLines.length >= 3 &&
      parseAbilityRow(rawLines[0]!) === null &&
      !rawLines[0]!.startsWith('@@')
    ) {
      abilityHeader = rawLines[0]!
      abilityStart = 1
    }
    const candidateLines = rawLines.slice(abilityStart)
    if (candidateLines.length >= 2) {
      const abilityRows: StructuredListRow[] = []
      let allAbility = true
      for (const line of candidateLines) {
        const row = parseAbilityRow(line)
        if (!row) {
          allAbility = false
          break
        }
        abilityRows.push(row)
      }
      if (allAbility && abilityRows.length >= 2) {
        return {
          kind: 'ability-list',
          ...(abilityHeader ? { headerText: abilityHeader } : {}),
          rows: abilityRows,
        }
      }
    }
  }

  // 2. Multi-line role-change or guess-pair list
  let headerText: string | undefined
  let workingLines = rawLines.slice()

  // Handle first line as pure header or `header: firstRow`
  // Lines ending with `:` / `：` (when >= 2 lines follow) are ALWAYS headers,
  // never data rows (prevents `#4号玩家 将相邻玩家变为爪牙：` being split as row 1).
  const firstLine = workingLines[0]!
  const firstEndsWithColon = /[：:]\s*$/.test(stripTextColorMarkup(firstLine))
  if (firstEndsWithColon && workingLines.length >= 3) {
    headerText = firstLine
    workingLines = workingLines.slice(1)
  } else {
    const firstIsRow =
      parseRoleChangeRow(firstLine) !== null ||
      parseGuessPairRow(firstLine, false) !== null
    if (!firstIsRow) {
      const colonIdx = findTopLevelColonIndex(firstLine)
      if (colonIdx > 0 && colonIdx < firstLine.length - 1) {
        const prefix = firstLine.slice(0, colonIdx + 1).trim()
        const afterColon = firstLine.slice(colonIdx + 1).trim()
        const guessHint = GUESS_HEADER_HINT_RE.test(prefix)
        if (
          parseRoleChangeRow(afterColon) !== null ||
          parseGuessPairRow(afterColon, guessHint) !== null
        ) {
          headerText = prefix
          workingLines = [afterColon, ...workingLines.slice(1)]
        } else if (isLikelyHeaderChunk(firstLine)) {
          headerText = firstLine
          workingLines = workingLines.slice(1)
        }
      } else if (isLikelyHeaderChunk(firstLine)) {
        headerText = firstLine
        workingLines = workingLines.slice(1)
      }
    }
  }

  const hasGuessHint = Boolean(headerText && GUESS_HEADER_HINT_RE.test(headerText))

  // Handle trailing conclusion appended to the last line (e.g. Alsaahir multi-step pipeline)
  let inlineFooter: string | undefined
  let inlineFooterSep = '，'
  if (workingLines.length >= 2) {
    const lastLine = workingLines[workingLines.length - 1]!
    if (
      parseRoleChangeRow(lastLine) === null &&
      parseGuessPairRow(lastLine, hasGuessHint) === null
    ) {
      for (const [sepRe, sepJoin] of [
        [/^，\s*/, '，'],
        [/^；\s*/, '；'],
        [/^。\s*/, '。'],
        [/^;\s*/, '; '],
        [/^,\s+/, ', '],
      ] as const) {
        const subParts = splitOutsideColorTags(lastLine, sepRe)
        if (subParts.length >= 2) {
          const headPart = subParts[0]!
          const tailParts = subParts.slice(1)
          const headIsRow =
            parseRoleChangeRow(headPart) !== null ||
            parseGuessPairRow(headPart, hasGuessHint) !== null
          if (
            headIsRow &&
            tailParts.every((p) => isLikelyConclusionChunk(p))
          ) {
            workingLines[workingLines.length - 1] = headPart
            inlineFooter = tailParts.join(sepJoin)
            inlineFooterSep = sepJoin
            break
          }
        }
      }
    }
  }

  const matched = tryMatchHomogeneousChunks(
    workingLines,
    headerText,
    inlineFooterSep,
  )
  if (!matched) return null
  if (inlineFooter) {
    matched.footerText = matched.footerText
      ? `${matched.footerText}${inlineFooterSep}${inlineFooter}`
      : inlineFooter
  }
  return matched
}

function tryParseSingleLine(text: string): StructuredListLayout | null {
  const trimmed = text.trim()
  if (!trimmed) return null

  // Case A: Leading colon intro (`@#p1公开杂耍猜测：...`, `@#p1 assigned Minions on Night 1: ...`)
  const colonIdx = findTopLevelColonIndex(trimmed)
  if (colonIdx > 0 && colonIdx < trimmed.length - 1) {
    const prefix = trimmed.slice(0, colonIdx + 1).trim()
    const body = trimmed.slice(colonIdx + 1).trim()
    // Ensure prefix is not itself an `@Role:` token
    if (!prefix.startsWith('@@') && !/^@[^#\s]/.test(prefix)) {
      const fromColon = trySplitBodyIntoList(body, prefix)
      if (fromColon) return fromColon
    }
  }

  // Case B: Full line split by delimiters (`；` / `，` / `、` / `, `)
  return trySplitBodyIntoList(trimmed, undefined)
}

function trySplitBodyIntoList(
  body: string,
  headerText: string | undefined,
): StructuredListLayout | null {
  // 1. Semicolon-separated
  if (/[；;]/.test(body)) {
    const parts = splitOutsideColorTags(body, /^[；;]\s*/)
    const hit = tryMatchHomogeneousChunks(parts, headerText, '；')
    if (hit) return hit
  }

  // 2. Chinese comma-separated (preserves inner `、` player groups like `A、B是恶魔，C、D是爪牙`)
  if (body.includes('，')) {
    const parts = splitOutsideColorTags(body, /^，\s*/)
    const hit = tryMatchHomogeneousChunks(parts, headerText, '，')
    if (hit) return hit
  }

  // 3. Chinese enumeration comma-separated (e.g. Juggler `A是@洗衣妇、B是@共情者、C是@酒鬼`)
  if (body.includes('、')) {
    const parts = splitOutsideColorTags(body, /^、\s*/)
    const hit = tryMatchHomogeneousChunks(parts, headerText, '，')
    if (hit) return hit
  }

  // 4. English comma-separated (with smart merge for multi-player prefixes like `@#p2, @#p3 as Demon(s)`)
  if (body.includes(',')) {
    const rawParts = splitOutsideColorTags(body, /^,\s*/)
    const directHit = tryMatchHomogeneousChunks(rawParts, headerText, ', ')
    if (directHit) return directHit
    const mergedParts = mergeEnglishCommaPlayerPrefixes(rawParts)
    if (mergedParts.length !== rawParts.length) {
      const mergedHit = tryMatchHomogeneousChunks(mergedParts, headerText, ', ')
      if (mergedHit) return mergedHit
    }
  }

  return null
}

/**
 * Detect homogeneous multi-item player/role pairings or multi-role ability lines
 * for publication-grade 3-column aligned rendering in both EventLogText and PNG export.
 *
 * Returns `null` for ordinary prose or single-item records so narrative sentences
 * are never misclassified or truncated.
 */
export function parseStructuredList(text: string): StructuredListLayout | null {
  if (!text || text.trim().length < 5) return null
  if (text.includes('\n')) {
    const multi = tryParseMultiLine(text)
    if (multi) return multi
  }
  return tryParseSingleLine(text)
}
