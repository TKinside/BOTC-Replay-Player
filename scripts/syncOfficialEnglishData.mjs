#!/usr/bin/env node
/**
 * Sync official English Blood on the Clocktower edition, role, wiki, and jinx
 * overlays from bra1n/townsquare and wiki.bloodontheclocktower.com.
 *
 * Generates (with LF line endings):
 *  - src/data/officialScripts.en.json
 *  - src/data/wikiRoleIndex.en.json
 *  - src/data/wikiJinxes.en.json
 *
 * Usage: NODE_USE_ENV_PROXY=1 node scripts/syncOfficialEnglishData.mjs
 */

import fs from 'node:fs/promises'
import path from 'node:path'

const TOWNSQUARE_ROLES_URL =
  'https://raw.githubusercontent.com/bra1n/townsquare/main/src/roles.json'
const TOWNSQUARE_EDITIONS_URL =
  'https://raw.githubusercontent.com/bra1n/townsquare/main/src/editions.json'
const TOWNSQUARE_HATRED_URL =
  'https://raw.githubusercontent.com/bra1n/townsquare/main/src/hatred.json'
const BOTC_WIKI_API = 'https://wiki.bloodontheclocktower.com/api.php'

const ROOT = process.cwd()
const OFFICIAL_SCRIPTS_ZH_PATH = path.resolve(ROOT, 'src/data/officialScripts.json')
const WIKI_INDEX_ZH_PATH = path.resolve(ROOT, 'src/data/wikiRoleIndex.json')
const WIKI_JINXES_ZH_PATH = path.resolve(ROOT, 'src/data/wikiJinxes.json')

const OFFICIAL_SCRIPTS_EN_PATH = path.resolve(ROOT, 'src/data/officialScripts.en.json')
const WIKI_INDEX_EN_PATH = path.resolve(ROOT, 'src/data/wikiRoleIndex.en.json')
const WIKI_JINXES_EN_PATH = path.resolve(ROOT, 'src/data/wikiJinxes.en.json')

const SKIP_CN_ONLY_EDITIONS = new Set(['华灯初上', '山雨欲来', '按牛涌动'])

/** Canonical wiki page titles for non-townsquare official experimental roles. */
const EXTRA_WIKI_TITLES = {
  alsaahir: 'Alsaahir',
  banshee: 'Banshee',
  boffin: 'Boffin',
  cacklejack: 'Cacklejack',
  gnome: 'Gnome',
  harpy: 'Harpy',
  hatter: 'Hatter',
  hermit: 'Hermit',
  highpriestess: 'High_Priestess',
  kazali: 'Kazali',
  knight: 'Knight',
  lordoftyphon: 'Lord_of_Typhon',
  ogre: 'Ogre',
  ojo: 'Ojo',
  organgrinder: 'Organ_Grinder',
  plaguedoctor: 'Plague_Doctor',
  princess: 'Princess',
  shugenja: 'Shugenja',
  steward: 'Steward',
  summoner: 'Summoner',
  villageidiot: 'Village_Idiot',
  vizier: 'Vizier',
  wizard: 'Wizard',
  wraith: 'Wraith',
  xaan: 'Xaan',
  yaggababble: 'Yaggababble',
  zealot: 'Zealot',
}

/** 31 Chinese wiki category labels mapped to concise English labels. */
const CATEGORY_LABELS_EN = {
  拜访说书人: 'Visit Storyteller',
  保护: 'Protection',
  暴露角色: 'Reveal Character',
  持续检测型能力: 'Ongoing Info',
  处决: 'Execution',
  额外死亡: 'Extra Death',
  疯狂: 'Madness',
  复活: 'Resurrection',
  更换选择目标: 'Target Swap',
  公开触发能力: 'Public Trigger',
  获得能力: 'Gain Ability',
  获取信息: 'Information',
  互动干扰: 'Misregistration',
  回溯型能力: 'Retrospective',
  进场能力: 'Setup / Entry',
  角色变化: 'Character Change',
  邻近: 'Neighbors',
  免死: 'Death Immunity',
  能力效果干扰: 'Droison / Interference',
  认知覆盖: 'Cognitive Override',
  设置调整: 'Setup Modification',
  死后能力保留: 'Works While Dead',
  死亡触发能力: 'On Death',
  特殊胜利失败条件: 'Win / Loss Condition',
  提名: 'Nomination',
  投票: 'Voting',
  限次能力: 'Limited Use',
  影响: 'Affects Others',
  阵营转变: 'Alignment Change',
  中毒: 'Poisoning',
  醉酒: 'Drunkenness',
}

const EDITION_LABELS_EN = {
  实验性角色: 'Experimental',
  角色列表: 'Characters',
  暗流涌动: 'Trouble Brewing',
  黯月初升: 'Bad Moon Rising',
  梦殒春宵: 'Sects & Violets',
  华灯初上: 'Huadeng (CN)',
  山雨欲来: 'Shanyu (CN)',
  按牛涌动: 'Community Variant',
}

const NGJ_EDITION_EN = {
  name: 'No Greater Joy',
  author: 'The Pandemonium Institute',
  summary:
    'The Pandemonium Institute’s flagship Teensyville script for 5–6 players, distilling core Blood on the Clocktower deduction with straightforward characters.',
  description:
    'No Greater Joy is an official Teensyville script created by The Pandemonium Institute for 5–6 players. Designed as an accessible entry point to fast, intimate games, it blends classic information gathering, deception, and a single Drunk or Baron twist.',
}

const LUF_EDITION_EN = {
  name: 'Laissez un Faire',
  author: 'The Pandemonium Institute',
  summary:
    'An official Teensyville script showcasing the Leviathan Demon—where executions count strictly and every day builds toward a tense endgame.',
  description:
    'Laissez un Faire is an official 5–6 player Teensyville script by The Pandemonium Institute centered around the Leviathan Demon, turning nominations, public claims, and patient deduction into a five-day countdown.',
}

const OFFICIAL_EDITION_LOGOS_EN = {
  tb: 'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/tb.png',
  bmr: 'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/bmr.png',
  snv: 'https://wiki.bloodontheclocktower.com/images/4/43/Logo_sects_and_violets.png',
  ngj: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MDAiIGhlaWdodD0iNTAwIj48ZyBmaWxsPSIjOTA0MjI0IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LWZhbWlseT0iR2VvcmdpYSxzZXJpZiIgZm9udC13ZWlnaHQ9ImJvbGQiPjxwYXRoIGQ9Ik00MCAxNDZINDYwVjE1MEg0MFpNNDAgMzk1SDQ2MFYzOTlINDBaIi8+PHRleHQgeD0iMjUwIiB5PSIxMjkiIGZvbnQtc2l6ZT0iODYiPk5PPC90ZXh0Pjx0ZXh0IHg9IjI1MCIgeT0iMjI4IiBmb250LXNpemU9Ijc4Ij5HUkVBVEVSPC90ZXh0Pjx0ZXh0IHg9IjI1MCIgeT0iMzYwIiBmb250LXNpemU9IjE0OCI+Sk9ZPC90ZXh0PjwvZz48L3N2Zz4=',
  luf: 'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/luf.png',
}

function cleanId(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function sortedPairKey(a, b) {
  const ca = cleanId(a)
  const cb = cleanId(b)
  return ca <= cb ? `${ca}::${cb}` : `${cb}::${ca}`
}

function summarizeDescription(desc) {
  const flat = String(desc ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (flat.length <= 140) return flat
  return `${flat.slice(0, 137).trimEnd()}…`
}

function stripWikitext(raw) {
  return String(raw ?? '')
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
    .replace(/'''([^']+)'''/g, '$1')
    .replace(/''([^']+)''/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseWikiRolePage(title, content) {
  const summaryMatch = content.match(
    /==\s*Summary\s*==\s*([\s\S]*?)(?=\n==|$)/i,
  )
  let ability = ''
  const bullets = []
  if (summaryMatch) {
    const lines = summaryMatch[1]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    const first = lines[0] ?? ''
    const quoted = first.match(/^"([\s\S]+?)"$/)
    ability = stripWikitext(quoted ? quoted[1] : first)
    for (const line of lines.slice(1)) {
      if (line.startsWith('*')) {
        const cleaned = stripWikitext(line.replace(/^\*+\s*/, ''))
        if (cleaned) bullets.push(cleaned)
      }
    }
  }

  const jinxes = []
  for (const m of content.matchAll(/\{\{Jinx\|([^}]+)\}\}/g)) {
    const parts = m[1].split('|').map((s) => stripWikitext(s))
    if (parts.length >= 4) {
      jinxes.push({
        targetName: parts[0],
        targetId: cleanId(parts[1]),
        rule: parts.slice(3).join(' | '),
      })
    }
  }

  return {
    name: title.replace(/_/g, ' '),
    ability,
    rulesHighlights: bullets.slice(0, 4),
    jinxes,
  }
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'BOTC-Replay-Player/1.0' },
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`)
  }
  return res.json()
}

async function fetchWikiPages(titles) {
  const results = new Map()
  for (let i = 0; i < titles.length; i += 40) {
    const batch = titles.slice(i, i + 40)
    const url = `${BOTC_WIKI_API}?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&titles=${encodeURIComponent(batch.join('|'))}`
    const data = await fetchJson(url)
    for (const page of Object.values(data.query?.pages ?? {})) {
      if (page.missing) continue
      const content = page.revisions?.[0]?.slots?.main?.['*'] ?? ''
      results.set(page.title, content)
    }
  }
  return results
}

async function fetchAllJinxTitles() {
  const url = `${BOTC_WIKI_API}?action=query&list=embeddedin&eititle=Template:Jinx&eilimit=500&format=json`
  const data = await fetchJson(url)
  return (data.query?.embeddedin ?? []).map((item) => item.title)
}

async function fetchWikiRoleIconUrls(roleIds) {
  const urlsById = new Map()
  for (let i = 0; i < roleIds.length; i += 45) {
    const batch = roleIds.slice(i, i + 45).map((id) => `File:Icon_${id}.png`)
    const url = `${BOTC_WIKI_API}?action=query&titles=${encodeURIComponent(batch.join('|'))}&prop=imageinfo&iiprop=url&format=json`
    const data = await fetchJson(url)
    for (const page of Object.values(data.query?.pages ?? {})) {
      const m = page.title?.match(/^File:Icon (\w+)\.png$/i)
      const imageUrl = page.imageinfo?.[0]?.url
      if (m && imageUrl) {
        urlsById.set(cleanId(m[1]), imageUrl)
      }
    }
  }
  return urlsById
}

async function writeJsonLf(targetPath, obj) {
  const json = `${JSON.stringify(obj, null, 2)}\n`
  await fs.writeFile(targetPath, json.replace(/\r\n/g, '\n'), 'utf8')
}

async function main() {
  const [
    officialZh,
    wikiIndexZh,
    wikiJinxesZh,
    townsquareRoles,
    townsquareEditions,
    townsquareHatred,
    jinxPageTitles,
  ] = await Promise.all([
    fs.readFile(OFFICIAL_SCRIPTS_ZH_PATH, 'utf8').then(JSON.parse),
    fs.readFile(WIKI_INDEX_ZH_PATH, 'utf8').then(JSON.parse),
    fs.readFile(WIKI_JINXES_ZH_PATH, 'utf8').then(JSON.parse),
    fetchJson(TOWNSQUARE_ROLES_URL),
    fetchJson(TOWNSQUARE_EDITIONS_URL),
    fetchJson(TOWNSQUARE_HATRED_URL),
    fetchAllJinxTitles(),
  ])

  const tsRolesById = new Map(
    townsquareRoles.map((r) => [cleanId(r.id), r]),
  )
  const tsEditionsById = new Map(
    townsquareEditions.map((e) => [cleanId(e.id), e]),
  )

  // Fetch extra experimental roles + all jinx pages from BOTC official wiki
  const titleSet = new Set([
    ...Object.values(EXTRA_WIKI_TITLES),
    ...jinxPageTitles,
  ])
  const wikiRawPages = await fetchWikiPages([...titleSet])

  const wikiParsedById = new Map()
  const wikiParsedByTitle = new Map()
  for (const [title, content] of wikiRawPages.entries()) {
    const parsed = parseWikiRolePage(title, content)
    const id = cleanId(title)
    wikiParsedById.set(id, parsed)
    wikiParsedByTitle.set(title, parsed)
  }

  // 1. Build src/data/officialScripts.en.json
  const editionsEn = {}
  const rolesEn = {}
  const officialRoleIds = Array.from(
    new Set(officialZh.editions.flatMap((ed) => ed.roles.map((r) => cleanId(r.id)))),
  )
  const wikiRoleIconsById = await fetchWikiRoleIconUrls(officialRoleIds)

  for (const ed of officialZh.editions) {
    const editionLogoUrl = OFFICIAL_EDITION_LOGOS_EN[ed.id]
    if (ed.id === 'ngj') {
      editionsEn[ed.id] = {
        ...NGJ_EDITION_EN,
        ...(editionLogoUrl ? { logoUrl: editionLogoUrl } : {}),
      }
    } else if (ed.id === 'luf') {
      const tsEd = tsEditionsById.get(ed.id)
      const desc = tsEd?.description?.trim() || LUF_EDITION_EN.description
      editionsEn[ed.id] = {
        name: tsEd?.name || LUF_EDITION_EN.name,
        author: tsEd?.author || LUF_EDITION_EN.author,
        ...(editionLogoUrl ? { logoUrl: editionLogoUrl } : {}),
        summary: tsEd?.description?.trim()
          ? summarizeDescription(desc)
          : LUF_EDITION_EN.summary,
        description: desc,
      }
    } else {
      const tsEd = tsEditionsById.get(ed.id)
      if (!tsEd) {
        throw new Error(`Missing Townsquare edition metadata for ${ed.id}`)
      }
      editionsEn[ed.id] = {
        name: tsEd.name,
        author: tsEd.author || ed.author,
        ...(editionLogoUrl ? { logoUrl: editionLogoUrl } : {}),
        summary: summarizeDescription(tsEd.description),
        description: tsEd.description,
      }
    }

    for (const role of ed.roles) {
      const id = cleanId(role.id)
      if (rolesEn[id]) continue
      const tsRole = tsRolesById.get(id)
      if (!tsRole) {
        throw new Error(`Missing Townsquare English role for built-in ID: ${id}`)
      }
      const imageUrl = wikiRoleIconsById.get(id)
      const entry = {
        name: tsRole.name,
        ability: tsRole.ability || undefined,
        ...(imageUrl ? { imageUrl } : {}),
      }
      if (Array.isArray(tsRole.reminders) && tsRole.reminders.length > 0) {
        entry.reminders = tsRole.reminders
      }
      if (
        Array.isArray(tsRole.remindersGlobal) &&
        tsRole.remindersGlobal.length > 0
      ) {
        entry.remindersGlobal = tsRole.remindersGlobal
      }
      if (tsRole.firstNightReminder) {
        entry.firstNightReminder = tsRole.firstNightReminder
      }
      if (tsRole.otherNightReminder) {
        entry.otherNightReminder = tsRole.otherNightReminder
      }
      rolesEn[id] = entry
    }
  }

  // 2. Build src/data/wikiRoleIndex.en.json
  const wikiRolesEn = {}
  const missingOfficialWiki = []

  for (const role of wikiIndexZh.roles) {
    if (SKIP_CN_ONLY_EDITIONS.has(role.edition)) continue
    const id = cleanId(role.id)
    const tsRole = tsRolesById.get(id)
    const explicitTitle = EXTRA_WIKI_TITLES[id]
    const wikiParsed =
      (explicitTitle ? wikiParsedByTitle.get(explicitTitle.replace(/_/g, ' ')) : undefined) ??
      wikiParsedById.get(id)

    if (tsRole) {
      wikiRolesEn[id] = {
        name: tsRole.name,
        ability: tsRole.ability || wikiParsed?.ability || undefined,
        ...(Array.isArray(tsRole.reminders) && tsRole.reminders.length > 0
          ? { reminders: tsRole.reminders }
          : {}),
        ...(wikiParsed?.rulesHighlights?.length
          ? { rulesHighlights: wikiParsed.rulesHighlights }
          : {}),
      }
    } else if (wikiParsed && wikiParsed.ability) {
      wikiRolesEn[id] = {
        name: wikiParsed.name,
        ability: wikiParsed.ability,
        ...(wikiParsed.rulesHighlights.length > 0
          ? { rulesHighlights: wikiParsed.rulesHighlights }
          : {}),
      }
    } else {
      missingOfficialWiki.push(`${role.id} (${role.name})`)
    }
  }

  // Also include extra Townsquare official roles if any id matches by alias
  if (missingOfficialWiki.length > 0) {
    throw new Error(
      `Missing official English wiki roles: ${missingOfficialWiki.join(', ')}`,
    )
  }

  // Verify every category in wikiRoleIndex.json is mapped
  for (const cat of wikiIndexZh.categories) {
    if (!CATEGORY_LABELS_EN[cat]) {
      throw new Error(`Missing English category mapping for: ${cat}`)
    }
  }

  // 3. Build src/data/wikiJinxes.en.json
  const jinxPairs = {}

  // Helper to resolve English name for an ID
  const enNameById = (id) =>
    rolesEn[cleanId(id)]?.name ||
    wikiRolesEn[cleanId(id)]?.name ||
    tsRolesById.get(cleanId(id))?.name ||
    wikiParsedById.get(cleanId(id))?.name ||
    id

  // Seed from townsquare/hatred.json first
  for (const item of townsquareHatred) {
    const aId = cleanId(item.id)
    for (const h of item.hatred ?? []) {
      const bId = cleanId(h.id)
      const key = sortedPairKey(aId, bId)
      const [firstId, secondId] = key.split('::')
      jinxPairs[key] = {
        roleAId: firstId,
        roleBId: secondId,
        roleAName: enNameById(firstId),
        roleBName: enNameById(secondId),
        rule: h.reason,
      }
    }
  }

  // Overlay with newer official BOTC Wiki {{Jinx|...}} entries
  for (const [idA, parsed] of wikiParsedById.entries()) {
    for (const j of parsed.jinxes) {
      const key = sortedPairKey(idA, j.targetId)
      const [firstId, secondId] = key.split('::')
      jinxPairs[key] = {
        roleAId: firstId,
        roleBId: secondId,
        roleAName:
          firstId === idA ? parsed.name : j.targetName || enNameById(firstId),
        roleBName:
          secondId === idA ? parsed.name : j.targetName || enNameById(secondId),
        rule: j.rule,
      }
    }
  }

  const officialOfficialJinxKeys = wikiJinxesZh.jinxes
    .filter((j) => j.edition === 'official')
    .map((j) => sortedPairKey(j.roleAId, j.roleBId))
  const coveredOfficialJinxes = officialOfficialJinxKeys.filter(
    (k) => Boolean(jinxPairs[k]),
  )

  await Promise.all([
    writeJsonLf(OFFICIAL_SCRIPTS_EN_PATH, {
      source: 'bra1n/townsquare + TPI',
      generatedAt: new Date().toISOString().slice(0, 10),
      editionCount: Object.keys(editionsEn).length,
      roleCount: Object.keys(rolesEn).length,
      editions: editionsEn,
      roles: rolesEn,
    }),
    writeJsonLf(WIKI_INDEX_EN_PATH, {
      source: 'wiki.bloodontheclocktower.com + bra1n/townsquare',
      generatedAt: new Date().toISOString().slice(0, 10),
      roleCount: Object.keys(wikiRolesEn).length,
      categories: CATEGORY_LABELS_EN,
      editions: EDITION_LABELS_EN,
      roles: wikiRolesEn,
    }),
    writeJsonLf(WIKI_JINXES_EN_PATH, {
      source: 'wiki.bloodontheclocktower.com + bra1n/townsquare',
      generatedAt: new Date().toISOString().slice(0, 10),
      jinxCount: Object.keys(jinxPairs).length,
      jinxes: jinxPairs,
    }),
  ])

  console.log(
    JSON.stringify(
      {
        officialEditions: Object.keys(editionsEn).length,
        officialRoles: Object.keys(rolesEn).length,
        wikiRolesEn: Object.keys(wikiRolesEn).length,
        wikiJinxesEn: Object.keys(jinxPairs).length,
        zhOfficialJinxesCovered: `${coveredOfficialJinxes.length}/${officialOfficialJinxKeys.length}`,
      },
      null,
      2,
    ),
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
