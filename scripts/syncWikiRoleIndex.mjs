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
  食人族: ['食人魔'],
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

function extractAbilityFromRolePage(wikitext) {
  const sectionMatch = wikitext.match(
    /==\s*角色能力\s*==([\s\S]*?)(?:\n==[^=]|$)/,
  )
  if (!sectionMatch) return ''
  let text = sectionMatch[1]
    .replace(/'''/g, '')
    .replace(/''/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  // Remove leading list bullets if present
  text = text.replace(/^\*\s*/, '').trim()
  return text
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
  console.log('1. Fetching overview & faction pages from Clocktower Wiki...')
  const overviewAndFactions = await fetchWikitextBatch([
    '角色能力类别总览',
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
    const aliases = KNOWN_ALIASES[r.name]

    const item = {
      id: r.id,
      name: r.name,
      ...(aliases ? { aliases } : {}),
      faction: r.faction,
      edition: r.edition,
      ability,
      categories,
      ...(infoSubtypes.length > 0 ? { infoSubtypes } : {}),
      ...(infoNote ? { infoNote } : {}),
    }
    roles.push(item)
  }

  roles.sort((a, b) => a.id.localeCompare(b.id) || a.name.localeCompare(b.name))

  const payload = {
    source: 'https://clocktower-wiki.gstonegames.com',
    overviewPage: '角色能力类别总览',
    generatedAt: new Date().toISOString().slice(0, 10),
    categoryCount: categoryNames.length,
    roleCount: roles.length,
    categories: categoryNames,
    roles,
  }

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true })
  await fs.writeFile(OUT_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8')
  console.log(`Done! Wrote ${roles.length} roles to ${OUT_FILE}`)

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
