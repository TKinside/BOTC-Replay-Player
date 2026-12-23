import type { FactionId, RoleDef, ScriptSnapshot } from '@/domain'
import type { AppLocale } from '@/i18n'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'

export interface ReplayImportPromptOptions {
  locale?: AppLocale
  multiGame?: boolean
  sliceCount?: number
  mode?: 'fixed-script' | 'auto-script'
  knownScriptNames?: readonly string[]
}

export interface ContinuationContext {
  playersSummary: string
  lastPhaseLabel: string
  tailEvents: readonly string[]
}

const FACTION_ORDER: readonly FactionId[] = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
]

const FACTION_HEADING_ZH: Record<FactionId, string> = {
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
  traveler: '旅行者',
  fabled: '传奇',
  loric: '奇闻',
  unknown: '其他',
}

const FACTION_HEADING_EN: Record<FactionId, string> = {
  townsfolk: 'Townsfolk',
  outsider: 'Outsiders',
  minion: 'Minions',
  demon: 'Demons',
  traveler: 'Travelers',
  fabled: 'Fabled',
  loric: 'Loric',
  unknown: 'Other',
}

function buildRoleRosterBlock(
  script: ScriptSnapshot,
  locale: AppLocale,
): string {
  const byFaction = new Map<FactionId, RoleDef[]>()
  for (const role of script.roles) {
    const list = byFaction.get(role.faction)
    if (list) list.push(role)
    else byFaction.set(role.faction, [role])
  }
  const headings = locale === 'en' ? FACTION_HEADING_EN : FACTION_HEADING_ZH
  const sep = locale === 'en' ? ', ' : '、'
  const lines: string[] = []
  for (const faction of FACTION_ORDER) {
    const roles = byFaction.get(faction)
    if (!roles || roles.length === 0) continue
    const names = roles.map((r) => localizeRoleName(r, locale)).join(sep)
    lines.push(`- ${headings[faction]}：${names}`)
  }
  return lines.join('\n')
}

/**
 * Build a precision Vision-LLM prompt calibrated for Blood on the Clocktower
 * replay long images (especially unnumbered round tables with inline `昵称(角色)` logs).
 */
export function buildReplayImportPrompt(
  script: ScriptSnapshot | null,
  options?: ReplayImportPromptOptions,
): string {
  const locale = options?.locale ?? 'zh-CN'
  const multiGame = options?.multiGame ?? false
  const sliceCount = options?.sliceCount ?? 0
  const autoMode = options?.mode === 'auto-script' || script === null
  const scriptName = script ? localizeScriptName(script, locale) : ''
  const rosterBlock = script ? buildRoleRosterBlock(script, locale) : ''
  const knownNames = (options?.knownScriptNames ?? []).filter(Boolean).slice(0, 40)
  const sliceNote =
    sliceCount > 1
      ? locale === 'en'
        ? `The replay image has been sliced top-to-bottom into ${sliceCount} overlapping images. Read them in order and deduplicate any overlapping boundary lines.`
        : `这份复盘长图已从上到下切分为 ${sliceCount} 张带少量重叠的高清切片，请按顺序完整读取，并自动去重切片衔接处的重复行。`
      : ''

  if (locale === 'en') {
    const scriptHeaderLines = autoMode
      ? [
          `Script Mode: AUTO-DETECT. Read the script name faithfully from the image header and write it to "scriptName". Do NOT force unfamiliar roles into another script.`,
          knownNames.length > 0
            ? `Known scripts in user library (reference only if exact match): ${knownNames.join(', ')}`
            : '',
          `Keep every role name exact as shown on the image; add "roleFaction" ("townsfolk" | "outsider" | "minion" | "demon" | "traveler" | "fabled" | "unknown") when visible from icon color or section.`,
        ]
      : [
          `Script: ${scriptName}`,
          `Allowed Role Roster (match every role name strictly to this list):`,
          rosterBlock || '- (empty script)',
        ]

    return [
      `You are a Blood on the Clocktower replay transcription assistant. Extract the replay image(s) strictly into JSON matching schema "botc-replay-import/v1".`,
      `Output ONLY valid JSON (inside a \`\`\`json code block or raw JSON), with zero extra commentary.`,
      sliceNote,
      ``,
      ...scriptHeaderLines.filter(Boolean),
      ``,
      `Round-table & Log Calibration Rules:`,
      `1. If the top circle has no seat numbers, assign seats 1..N clockwise starting at the 12 o'clock position.`,
      `2. Cross-check each player's STARTING role with early log lines formatted like "Name(Role)" or "Name(Role/Override)[Gained]". Mid-game role changes belong in events, NOT as the starting seat role.`,
      `3. For cognitive override roles (e.g. Drunk/Lunatic/Marionette): put the perceived role in "role" and the true override role in "overrideRole".`,
      `4. Preserve storyteller dialogue, player quotes, Savant dual info, and voting lines faithfully in "events".`,
      `5. Normalize players cleanly as exact nicknames from "players" (e.g. "Alice chose Bob"), and use exact role names${autoMode ? ' as shown in the image' : ' from the roster above'}. For state changes, use crisp canonical BOTC phrasing so auto-sync triggers reliably: "Alice died due to Bob's ability.", "Alice was executed.", "Alice became poisoned.", "Alice revived.", "Alice is now evil Imp.", "Alice gained the ability of Imp." Keep pure player chatter/opinions distinct from actual game events. Each event entry may be either a string or { "text": "...", "type": "announce" | "custom" } ("announce" for game actions/storyteller rulings, "custom" for freeform chatter/notes).`,
      `6. Extract up to 3 Demon bluffs in "demonBluffs" if shown (e.g. "showed 3 not-in-play roles" or bluff cards).`,
      `7. Set "winner" to "good" | "evil" | "other" | "unset" (use "other" with "winnerNote" for draw/custom wins).`,
      multiGame
        ? `8. If multiple games are provided, return a JSON array of replay objects.`
        : `8. Return a single JSON object (or an array if multiple games appear).`,
      ``,
      `JSON Schema:`,
      `{`,
      `  "schema": "botc-replay-import/v1",`,
      `  "scriptName": "Script title shown on image (optional)",`,
      `  "title": "Optional game title",`,
      `  "playedAt": "YYYY-MM-DD (optional)",`,
      `  "winner": "good | evil | other | unset",`,
      `  "winnerNote": "Optional note",`,
      `  "demonBluffs": ["Role1", "Role2", "Role3"],`,
      `  "players": [`,
      `    { "seat": 1, "name": "Nickname", "role": "Starting Perceived Role", "roleFaction": "townsfolk|outsider|minion|demon|traveler|fabled|unknown", "overrideRole": "Optional True Override Role" }`,
      `  ],`,
      `  "phases": [`,
      `    { "kind": "setup | night | day", "index": 1, "label": "Setup / Night 1 / Day 1", "events": ["Event line 1", "Event line 2"] }`,
      `  ]`,
      `}`,
    ]
      .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
      .join('\n')
  }

  const scriptHeaderLinesZh = autoMode
    ? [
        `剧本模式：**自动识别剧本**。请忠实提取图片标题中的剧本名填入 \`scriptName\`；**严禁**把陌生角色硬改成其他剧本里的角色名。`,
        knownNames.length > 0
          ? `本地已有剧本名参考（仅在确定相同时采用）：${knownNames.join('、')}`
          : '',
        `所有角色名请按长图原文准确提取；若能从图标颜色或分区看出阵营，请同步填入 \`roleFaction\`（\`townsfolk\` / \`outsider\` / \`minion\` / \`demon\` / \`traveler\` / \`fabled\` / \`unknown\`）。`,
      ]
    : [
        `当前剧本：${scriptName}`,
        `允许的角色名单（所有角色名必须严格从以下名单中选择，遇模糊图标优先结合日志括号核对）：`,
        rosterBlock || '- （空剧本）',
      ]

  return [
    `你是「血染钟楼」复盘记录整理助手。请仔细阅读我提供的复盘长图${sliceCount > 1 ? '（已切分为多张切片）' : ''}，将其准确整理为符合 \`botc-replay-import/v1\` 格式的 JSON。`,
    `只输出合法 JSON（放进 \`\`\`json 代码块或直接输出纯 JSON），不要附带多余解释。`,
    sliceNote,
    ``,
    ...scriptHeaderLinesZh.filter(Boolean),
    ``,
    `【小程序长图识别校准规则】`,
    `1. **圆桌座次**：若顶部圆桌没有数字编号，统一以 **12 点钟正上方** 为 1 号位，按**顺时针方向**依次编为 1..N 号位。`,
    `2. **交叉核对开局角色**：仅靠圆桌图标容易认错，请结合下方「准备阶段 / 第1夜 / 第1天」日志里的 \`昵称(角色)\`、\`昵称(角色)[额外能力]\` 交叉校准每位玩家的**开局角色**；中途被变身的角色（如第 3 夜从占卜师变成沙巴洛斯）不要覆盖开局角色，而是写入对应阶段的事件里。`,
    `3. **酒鬼 / 疯子 / 提线木偶**：\`role\` 填他**以为自己是**的假角色（表象），\`overrideRole\` 填他**真实**的认知覆盖角色（如 \`酒鬼\`、\`疯子\`）；普通角色省略 \`overrideRole\`。`,
    `4. **完整保留对局细节**：保留说书人对话、玩家发言、博学者双条信息、投票明细、胜负宣告；不要擅自总结或删减事件。`,
    `5. **玩家与动作表达**：事件文本尽量使用玩家原昵称与${autoMode ? '准确的原始角色名' : '名单里的精确角色名'}。状态变化尽量采用清晰的钟楼标准句式以便自动联动圆桌帷幕与状态：如 \`玩家A 因 玩家B 的能力死亡了。\`、\`玩家A 被处决了。\`、\`玩家A 中毒了。\`、\`玩家A 复活了。\`、\`玩家A 现在是 邪恶阵营的 角色B。\`、\`玩家A 获得了 角色B 的能力。\`；\`events\` 每项既可写纯字符串，也可写 \`{ "text": "...", "type": "announce" | "custom" }\`（对局操作与说书人宣告标 \`announce\`，纯发言闲聊标 \`custom\`）。`,
    `6. **恶魔伪装与胜负**：若日志或底部有「恶魔伪装 / 不在场角色」，填入 \`demonBluffs\`（最多 3 个）；若文末有胜负宣告，将 \`winner\` 设为 \`good\` / \`evil\` / \`other\` / \`unset\`（平局或第三方胜利填 \`other\` 并在 \`winnerNote\` 注明）。`,
    multiGame
      ? `7. 若本次包含多局游戏，请输出包含多个对象的 JSON 数组 \`[ { ... }, { ... } ]\`。`
      : `7. 单局输出单个 JSON 对象 \`{ ... }\`；若识别到多局也可输出 JSON 数组 \`[ ... ]\`。`,
    ``,
    `输出 JSON 结构示例：`,
    `{`,
    `  "schema": "botc-replay-import/v1",`,
    `  "scriptName": "全员追忆（无华山）",`,
    `  "title": "全员追忆（无华山）",`,
    `  "playedAt": "2026-12-19",`,
    `  "winner": "evil",`,
    `  "winnerNote": "",`,
    `  "demonBluffs": ["角色A", "角色B", "角色C"],`,
    `  "players": [`,
    `    { "seat": 1, "name": "玩家昵称", "role": "开局表象角色", "roleFaction": "townsfolk", "overrideRole": "可选，仅酒鬼/疯子等填真实角色" }`,
    `  ],`,
    `  "phases": [`,
    `    { "kind": "setup", "index": 1, "label": "准备阶段", "events": ["玩家A 获得了 召唤师 的能力。"] },`,
    `    { "kind": "night", "index": 1, "label": "第 1 夜", "events": ["……"] },`,
    `    { "kind": "day", "index": 1, "label": "第 1 天", "events": ["……"] }`,
    `  ]`,
    `}`,
  ]
    .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
    .join('\n')
}

/**
 * Build a continuation prompt for subsequent batches of slices of the SAME long image
 * so the model preserves seat nicknames and avoids duplicating overlap lines.
 */
export function buildContinuationSlicePrompt(
  script: ScriptSnapshot | null,
  prevContext: ContinuationContext,
  locale: AppLocale = 'zh-CN',
): string {
  const rosterBlock = script ? buildRoleRosterBlock(script, locale) : ''
  const tailBlock = prevContext.tailEvents
    .slice(-4)
    .map((e, i) => `  ${i + 1}. ${e}`)
    .join('\n')

  if (locale === 'en') {
    return [
      `This is the NEXT slice batch of the SAME Blood on the Clocktower replay game.`,
      `Keep all player nicknames & role names consistent with the established roster below:`,
      `Known Players: ${prevContext.playersSummary}`,
      `Last Phase Seen: ${prevContext.lastPhaseLabel}`,
      tailBlock ? `Last Events Seen (do NOT duplicate these overlapping lines):\n${tailBlock}` : '',
      rosterBlock ? `\nAllowed Role Roster:\n${rosterBlock}` : '',
      ``,
      `Return ONLY valid JSON with schema "botc-replay-import/v1" containing only the NEW phases/events (you may repeat "scriptName", "winner", "winnerNote", "demonBluffs" if they appear in this batch).`,
    ]
      .filter(Boolean)
      .join('\n')
  }

  return [
    `这是**同一局**血染钟楼复盘长图的**后续切片**，请接着上一段继续提取，不要重复已经输出过的重叠行。`,
    `已知座次与开局角色：${prevContext.playersSummary}`,
    `上一段结束于：${prevContext.lastPhaseLabel}`,
    tailBlock ? `上一段末尾事件（衔接处请勿重复输出）：\n${tailBlock}` : '',
    rosterBlock ? `\n允许的角色名单：\n${rosterBlock}` : '',
    ``,
    `只输出合法 JSON（\`botc-replay-import/v1\`），仅包含本批切片中**新增**的 \`phases\` 与 \`events\`；若本批出现新确认的剧本名、胜负或恶魔伪装请一并填入 \`scriptName\` / \`winner\` / \`winnerNote\` / \`demonBluffs\`。`,
  ]
    .filter(Boolean)
    .join('\n')
}
