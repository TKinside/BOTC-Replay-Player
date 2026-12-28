#!/usr/bin/env node
/**
 * Sync official & Huadeng/Shanyu character ability index from the official
 * Chinese Clocktower Wiki (https://clocktower-wiki.gstonegames.com/api.php).
 *
 * Generates src/data/wikiRoleIndex.json containing:
 *  - Official character IDs, canonical names, known Chinese aliases, factions, editions
 *  - Official Chinese ability text from each character's == 角色能力 == section
 *  - Structured wiki ability category tags from 「角色能力类别总览」 (31 categories)
 *  - Structured information sub-types from 「获取信息」
 *
 * Usage: node scripts/syncWikiRoleIndex.mjs
 */

import fs from 'node:fs/promises'
import path from 'node:path'

const API_BASE = 'https://clocktower-wiki.gstonegames.com/api.php'
const OUT_FILE = path.resolve(process.cwd(), 'src/data/wikiRoleIndex.json')
const JINX_OUT_FILE = path.resolve(process.cwd(), 'src/data/wikiJinxes.json')

/** Common Chinese translation aliases between official wiki & community scripts (Townsquare/TB). */
const KNOWN_ALIASES = {
  送葬者: ['殡仪员'],
  猎手: ['杀手'],
  贞洁者: ['圣女'],
  镇长: ['市长'],
  占卜师: ['预言家'],
  教父: ['黑帮老大'],
  沙巴洛斯: ['沙巴洛兹'],
  僵怖: ['僵尸'],
  魔鬼代言人: ['魔鬼辩护人'],
  城镇公告员: ['公告员'],
  卖花女孩: ['卖花女'],
  杂耍艺人: ['杂耍者'],
  筑梦师: ['造梦师'],
  心上人: ['甜心'],
  畸形秀演员: ['畸形人'],
  理发师: ['剃头匠'],
  女裁缝: ['裁缝'],
  钟表匠: ['修表匠'],
  集骨者: ['骨头收集者'],
  流莺: ['妓女'],
  失忆者: ['健忘者'],
  气球驾驶员: ['热气球驾驶员'],
  罂粟种植者: ['罂粟花农'],
  异端分子: ['异端'],
  灵言师: ['灵媒'],
}

const FACTION_PAGES = [
  { title: '镇民', faction: 'townsfolk' },
  { title: '外来者', faction: 'outsider' },
  { title: '爪牙', faction: 'minion' },
  { title: '恶魔', faction: 'demon' },
  { title: '旅行者', faction: 'traveler' },
]

function normalizeId(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

async function fetchWikitextBatch(titles) {
  const result = new Map()
  const chunkSize = 40
  for (let i = 0; i < titles.length; i += chunkSize) {
    const chunk = titles.slice(i, i + chunkSize)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      rvprop: 'content',
      rvslots: 'main',
      redirects: '1',
      format: 'json',
      titles: chunk.join('|'),
    })
    const res = await fetch(`${API_BASE}?${params.toString()}`)
    if (!res.ok) {
      throw new Error(`Wiki API HTTP ${res.status} on batch ${i}`)
    }
    const data = await res.json()
    const redirects = new Map()
    for (const r of data.query?.redirects || []) {
      redirects.set(r.from, r.to)
    }
    const pages = data.query?.pages || {}
    const byTitle = new Map()
    for (const page of Object.values(pages)) {
      if (!page || page.missing !== undefined) continue
      const content =
        page.revisions?.[0]?.slots?.main?.['*'] ??
        page.revisions?.[0]?.['*'] ??
        ''
      byTitle.set(page.title, content)
    }
    for (const reqTitle of chunk) {
      const resolved = redirects.get(reqTitle) ?? reqTitle
      if (byTitle.has(resolved)) {
        result.set(reqTitle, byTitle.get(resolved))
      }
    }
  }
  return result
}

function parseFactionPageRoles(wikitext, faction) {
  const roles = []
  let currentEdition = ''
  const lines = wikitext.split(/\r?\n/)
  for (const line of lines) {
    const heading = line.match(/^==\s*([^=]+?)\s*==$/)
    if (heading) {
      currentEdition = heading[1].trim()
      continue
    }
    // Gallery line: File:Washerwoman.png|link=洗衣妇|[[洗衣妇]]
    const galleryMatch = line.match(
      /File:([^|]+?)\.(?:png|jpg|jpeg|webp)\|[^[]*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/i,
    )
    if (galleryMatch) {
      const fileStem = galleryMatch[1].trim()
      const name = galleryMatch[2].trim()
      if (name && !name.includes(':')) {
        roles.push({
          id: normalizeId(fileStem),
          name,
          faction,
          edition: currentEdition || '未知',
        })
      }
    }
  }
  return roles
}

function parseExtraCollectionPageRoles(wikitext, editionName) {
  const roles = []
  const factionMap = {
    镇民: 'townsfolk',
    外来者: 'outsider',
    爪牙: 'minion',
    恶魔: 'demon',
    旅行者: 'traveler',
  }
  let currentFaction = null
  for (const line of wikitext.split(/\r?\n/)) {
    const heading = line.match(/^==\s*([^=]+?)\s*==$/)
    if (heading) {
      const label = heading[1].trim()
      currentFaction = factionMap[label] ?? null
      continue
    }
    if (!currentFaction) continue
    const galleryMatch = line.match(
      /File:([^|]+?)\.(?:png|jpg|jpeg|webp)\|[^[]*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/i,
    )
    if (galleryMatch) {
      const fileStem = galleryMatch[1].trim()
      const name = galleryMatch[2].trim()
      if (name && !name.includes(':')) {
        roles.push({
          id: normalizeId(fileStem),
          name,
          faction: currentFaction,
          edition: editionName,
        })
      }
    }
  }
  return roles
}

function cleanWikitext(raw) {
  return String(raw || '')
    .replace(/'''/g, '')
    .replace(/''/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

function truncateText(text, maxChars) {
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  return `${chars.slice(0, maxChars - 1).join('').trimEnd()}…`
}

function extractRawSection(wikitext, headingName) {
  const escaped = headingName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = wikitext.match(
    new RegExp(`==\\s*${escaped}\\s*==([\\s\\S]*?)(?:\\n==[^=]|$)`),
  )
  return match ? match[1] : ''
}

function extractAbilityFromRolePage(wikitext) {
  const raw = extractRawSection(wikitext, '角色能力')
  if (!raw) return ''
  const text = cleanWikitext(raw).replace(/\s+/g, ' ').trim()
  return text.replace(/^\*\s*/, '').trim()
}

function extractHowToRunSummary(wikitext) {
  const raw = extractRawSection(wikitext, '运作方式')
  if (!raw) return ''
  const cleaned = cleanWikitext(raw)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\*+\s*/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  return truncateText(cleaned, 280)
}

function inferReminderClearAt(timingText) {
  if (!timingText) return 'unknown'
  if (/黎明|下个黎明/.test(timingText)) return 'dawn'
  if (/黄昏|下个黄昏/.test(timingText)) return 'dusk'
  if (/不移除|不会移除|永久|直到游戏结束/.test(timingText)) return 'never'
  return 'unknown'
}

function extractReminders(wikitext) {
  const raw = extractRawSection(wikitext, '提示标记')
  if (!raw) return []
  const reminders = []
  const seen = new Set()
  let current = null

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = cleanWikitext(rawLine)
    if (!line) continue
    if (/^\*+/.test(line)) {
      const label = line
        .replace(/^\*+\s*/, '')
        .replace(/[「」“”"']/g, '')
        .trim()
      if (!label || /^(?:放置时机|放置条件|移除时机|作用)/.test(label)) continue
      if (!seen.has(label)) {
        seen.add(label)
        current = { label, clearAt: 'unknown' }
        reminders.push(current)
      } else {
        current = reminders.find((r) => r.label === label) ?? null
      }
      continue
    }
    const removeMatch = line.match(/^移除时机\s*[：:]\s*(.+)$/)
    if (removeMatch && current && current.clearAt === 'unknown') {
      current.clearAt = inferReminderClearAt(removeMatch[1])
    }
  }
  return reminders.slice(0, 6)
}

function extractRulesHighlights(wikitext) {
  const raw = extractRawSection(wikitext, '规则细节')
  if (!raw) return []
  const items = []
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed.startsWith('*')) continue
    const cleaned = cleanWikitext(trimmed.replace(/^\*+\s*/, '')).replace(
      /\s+/g,
      ' ',
    )
    if (cleaned) {
      items.push(truncateText(cleaned, 120))
    }
    if (items.length >= 3) break
  }
  return items
}

function deriveRoleMechanics({ ability, categories, howToRun, reminders, rulesHighlights }) {
  const combined = `${ability} ${howToRun}`.trim()
  const catSet = new Set(categories)
  const timing = []
  const addTiming = (t) => {
    if (!timing.includes(t)) timing.push(t)
  }

  if (
    /在你的首个夜晚|在首个夜晚|首个夜晚[，,：:]\s*(?:唤醒|你要|你得知|你可以)/.test(
      combined,
    )
  ) {
    addTiming('first-night')
  }
  if (/除首个夜晚以外的每个夜晚|每个夜晚\*/.test(combined)) {
    addTiming('other-nights')
  } else if (/每个夜晚(?:[，,：:]|\s|$)/.test(combined)) {
    addTiming('every-night')
  }
  if (
    /每个白天|公开声明|公开猜测|公开选择|在白天/.test(combined) ||
    catSet.has('拜访说书人') ||
    catSet.has('公开触发能力')
  ) {
    addTiming('day')
  }
  if (/当你死亡|如果你死亡|死于处决|被处决死亡/.test(combined) || catSet.has('死亡触发能力')) {
    addTiming('on-death')
    if (/处决/.test(combined)) addTiming('on-execution')
  }
  if (/游戏开始时|设置阶段/.test(combined)) {
    addTiming('setup')
  }
  if (timing.length === 0) {
    addTiming('passive')
  }

  const oncePerGame =
    catSet.has('限次能力') || /每局游戏限一次|每局限一次|限一次/.test(combined)
  const worksWhileDead =
    catSet.has('死后能力保留') ||
    catSet.has('死亡触发能力') ||
    /即使你已死亡|当你死亡时|死后/.test(combined)

  return {
    timing,
    oncePerGame,
    worksWhileDead,
    ...(reminders.length > 0 ? { reminders } : {}),
    ...(howToRun ? { howToRun } : {}),
    ...(rulesHighlights.length > 0 ? { rulesHighlights } : {}),
  }
}

function parseJinxesPage(wikitext, roleNameToEntry) {
  const sections = [
    { heading: '相克规则列表', edition: 'official' },
    { heading: '与华灯初上系列角色相关的相克规则', edition: '华灯初上' },
  ]
  const jinxes = []
  const seenKeys = new Set()

  for (const { heading, edition } of sections) {
    const raw = extractRawSection(wikitext, heading)
    if (!raw) continue
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line) continue
      const match = line.match(
        /^\[\[([^\]|]+)(?:\|[^\]]+)?\]\]\s*与\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]\s*[：:]\s*(.+)$/,
      )
      if (!match) continue
      const nameA = match[1].trim()
      const nameB = match[2].trim()
      const rule = cleanWikitext(match[3]).replace(/\s+/g, ' ').trim()
      if (!nameA || !nameB || !rule) continue

      const entryA = roleNameToEntry.get(nameA)
      const entryB = roleNameToEntry.get(nameB)
      const idA = entryA?.id ?? (normalizeId(nameA) || nameA)
      const idB = entryB?.id ?? (normalizeId(nameB) || nameB)
      const dedupeKey = [nameA, nameB].sort().join('|') + `|${edition}`
      if (seenKeys.has(dedupeKey)) continue
      seenKeys.add(dedupeKey)

      jinxes.push({
        roleAId: idA,
        roleAName: nameA,
        roleBId: idB,
        roleBName: nameB,
        rule,
        edition,
      })
    }
  }
  return jinxes
}

/**
 * Parse a wiki ability category page's `== 相关角色 ==` section.
 * Returns Map<roleName, { subcategories: Set<string>, notes: string[] }>.
 */
function parseCategoryPage(wikitext) {
  const result = new Map()
  const idx = wikitext.search(/==\s*相关角色\s*==/)
  if (idx < 0) return result
  const after = wikitext.slice(idx)
  const endMatch = after.slice(10).search(/\n==[^=]/)
  const section = endMatch >= 0 ? after.slice(0, 10 + endMatch) : after

  let currentSub = ''
  for (const rawLine of section.split(/\r?\n/)) {
    const line = rawLine.trim()
    const subMatch = line.match(/^===\s*([^=]+?)\s*===$/)
    if (subMatch) {
      currentSub = subMatch[1].trim()
      continue
    }
    // Role bullet lines: * [[僧侣]]  OR  ** [[刺客]]（爪牙）...
    if (!line.startsWith('*')) continue
    // Skip edition header lines like `* '''暗流涌动'''`
    if (/^\*\s*'''/.test(line) && !line.includes('[[')) continue

    const firstLink = line.match(/^\*+\s*\[\[([^\]|]+)(?:\|[^\]]+)?\]\](.*)$/)
    if (!firstLink) continue
    const roleName = firstLink[1].trim()
    const rest = firstLink[2]
      .replace(/'''/g, '')
      .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
      .replace(/\[\[([^\]]+)\]\]/g, '$1')
      .trim()

    if (!result.has(roleName)) {
      result.set(roleName, { subcategories: new Set(), notes: [] })
    }
    const entry = result.get(roleName)
    if (currentSub) entry.subcategories.add(currentSub)
    if (rest) entry.notes.push(rest)
  }
  return result
}

async function main() {
  console.log('1. Fetching overview, faction & jinx pages from Clocktower Wiki...')
  const overviewAndFactions = await fetchWikitextBatch([
    '角色能力类别总览',
    '相克规则',
    '传奇角色',
    ...FACTION_PAGES.map((f) => f.title),
    '华灯初上',
    '山雨欲来',
  ])

  const overviewText = overviewAndFactions.get('角色能力类别总览') || ''
  const categoryNames = Array.from(
    overviewText.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g),
    (m) => m[1].trim(),
  ).filter(Boolean)
  console.log(`   Found ${categoryNames.length} official ability categories.`)

  // Collect all roles keyed by canonical Chinese name
  const roleMap = new Map()
  for (const { title, faction } of FACTION_PAGES) {
    const wt = overviewAndFactions.get(title) || ''
    for (const r of parseFactionPageRoles(wt, faction)) {
      if (!roleMap.has(r.name)) {
        roleMap.set(r.name, r)
      }
    }
  }
  for (const editionName of ['华灯初上', '山雨欲来']) {
    const wt = overviewAndFactions.get(editionName) || ''
    for (const r of parseExtraCollectionPageRoles(wt, editionName)) {
      if (!roleMap.has(r.name)) {
        roleMap.set(r.name, r)
      }
    }
  }
  console.log(`   Collected ${roleMap.size} unique roles from faction & collection pages.`)

  console.log('2. Fetching all 31 ability category pages...')
  const categoryPages = await fetchWikitextBatch(categoryNames)

  const roleCategories = new Map()
  const roleInfoSubtypes = new Map()
  const roleInfoNotes = new Map()
  const roleCategorySubtypes = new Map()

  for (const catName of categoryNames) {
    const wt = categoryPages.get(catName) || ''
    const parsed = parseCategoryPage(wt)
    for (const [roleName, data] of parsed.entries()) {
      if (!roleCategories.has(roleName)) roleCategories.set(roleName, new Set())
      roleCategories.get(roleName).add(catName)

      if (data.subcategories.size > 0) {
        if (!roleCategorySubtypes.has(roleName)) {
          roleCategorySubtypes.set(roleName, new Set())
        }
        for (const sub of data.subcategories) {
          roleCategorySubtypes.get(roleName).add(`${catName}:${sub}`)
        }
      }

      if (catName === '获取信息') {
        if (!roleInfoSubtypes.has(roleName)) {
          roleInfoSubtypes.set(roleName, new Set())
        }
        for (const sub of data.subcategories) {
          roleInfoSubtypes.get(roleName).add(sub)
        }
        if (data.notes.length > 0) {
          roleInfoNotes.set(roleName, data.notes.join(' '))
        }
      }
    }
  }

  // Fetch ability text for all collected roles
  const allRoleNames = Array.from(roleMap.keys())
  console.log(`3. Fetching ability text for ${allRoleNames.length} roles...`)
  const rolePages = await fetchWikitextBatch(allRoleNames)

  const roles = []
  for (const r of roleMap.values()) {
    const wt = rolePages.get(r.name) || ''
    const ability = extractAbilityFromRolePage(wt)
    const categories = Array.from(roleCategories.get(r.name) ?? []).sort()
    const infoSubtypes = Array.from(roleInfoSubtypes.get(r.name) ?? [])
    const infoNote = roleInfoNotes.get(r.name)
    const rawAliases = KNOWN_ALIASES[r.name]
    const aliases = rawAliases?.filter(
      (alias) => alias !== r.name && !roleMap.has(alias),
    )
    const howToRun = extractHowToRunSummary(wt)
    const reminders = extractReminders(wt)
    const rulesHighlights = extractRulesHighlights(wt)
    const mechanics = deriveRoleMechanics({
      ability,
      categories,
      howToRun,
      reminders,
      rulesHighlights,
    })

    const item = {
      id: r.id,
      name: r.name,
      ...(aliases && aliases.length > 0 ? { aliases } : {}),
      faction: r.faction,
      edition: r.edition,
      ability,
      categories,
      ...(infoSubtypes.length > 0 ? { infoSubtypes } : {}),
      ...(infoNote ? { infoNote } : {}),
      mechanics,
    }
    roles.push(item)
  }

  roles.sort((a, b) => a.id.localeCompare(b.id) || a.name.localeCompare(b.name))

  const jinxText = overviewAndFactions.get('相克规则') || ''
  const jinxes = parseJinxesPage(jinxText, roleMap)

  const generatedAt = new Date().toISOString().slice(0, 10)
  const payload = {
    source: 'https://clocktower-wiki.gstonegames.com',
    overviewPage: '角色能力类别总览',
    generatedAt,
    categoryCount: categoryNames.length,
    roleCount: roles.length,
    categories: categoryNames,
    roles,
  }

  const jinxPayload = {
    source: 'https://clocktower-wiki.gstonegames.com',
    jinxPage: '相克规则',
    generatedAt,
    jinxCount: jinxes.length,
    jinxes,
  }

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true })
  await fs.writeFile(OUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8')
  await fs.writeFile(JINX_OUT_FILE, JSON.stringify(jinxPayload, null, 2) + '\n', 'utf8')
  console.log(`Done! Wrote ${roles.length} roles to ${OUT_FILE} and ${jinxes.length} jinxes to ${JINX_OUT_FILE}`)

  // Quick sanity check output for key roles
  for (const sample of ['刺客', '僧侣', '占卜师', '投毒者', '送葬者', '麻脸巫婆', '洗脑师', '哲学家', '间谍', '水手', '旅店老板', '教授']) {
    const found = roles.find((x) => x.name === sample)
    console.log(
      `  [${sample}] id=${found?.id} cats=${JSON.stringify(found?.categories)} info=${JSON.stringify(found?.infoSubtypes)}`,
    )
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
