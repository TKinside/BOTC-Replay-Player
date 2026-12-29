#!/usr/bin/env node
/**
 * Sync official Fabled (传奇角色) and Loric (奇遇角色) character definitions
 * from the Chinese Clocktower Wiki (https://clocktower-wiki.gstonegames.com/api.php)
 * and overlay English metadata from the official English Wiki API when reachable.
 *
 * Writes SEPARATE files so `src/data/wikiRoleIndex.json` (205 roles) stays untouched:
 *   - src/data/wikiSpecialRoles.json
 *   - src/data/wikiSpecialRoles.en.json
 *
 * Usage: node scripts/syncSpecialRoles.mjs
 */

import fs from 'node:fs/promises'
import path from 'node:path'

const CN_API_BASE = 'https://clocktower-wiki.gstonegames.com/api.php'
const EN_API_BASE = 'https://wiki.bloodontheclocktower.com/api.php'
const OUT_ZH = path.resolve(process.cwd(), 'src/data/wikiSpecialRoles.json')
const OUT_EN = path.resolve(process.cwd(), 'src/data/wikiSpecialRoles.en.json')

const SPECIAL_PAGES = [
  { title: '传奇角色', team: 'fabled' },
  { title: '奇遇角色', team: 'loric' },
]

function normalizeId(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function stripWikitext(raw) {
  return String(raw || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:ref|small|sup|sub|span|div|center|font|b|i|u|strong|em)[^>]*>/gi, '')
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/'''?/g, '')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractSection(wikitext, heading) {
  const re = new RegExp(`==\\s*${heading}\\s*==\\s*([\\s\\S]*?)(?=\\n==\\s*[^=]|$)`)
  const m = String(wikitext || '').match(re)
  return m ? m[1].trim() : ''
}

function parseGalleryEntries(wikitext) {
  const entries = []
  const seen = new Set()
  const re = /File:\s*([^|\n]+?)\s*\|\s*link=([^|\n]+?)\s*\|/gi
  let m
  while ((m = re.exec(String(wikitext || ''))) !== null) {
    const fileName = m[1].trim()
    const name = m[2].trim().replace(/^\[\[/, '').replace(/\]\]$/, '')
    if (!name || name === '传奇角色' || name === '奇遇角色' || seen.has(name)) continue
    seen.add(name)
    const stem = fileName.replace(/\.(png|webp|jpg|jpeg)$/i, '')
    const guessedId = normalizeId(stem)
    entries.push({ name, guessedId, fileName })
  }
  return entries
}

async function fetchJson(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return res.json()
}

async function fetchWikitextBatch(base, titles) {
  const map = new Map()
  for (let i = 0; i < titles.length; i += 30) {
    const chunk = titles.slice(i, i + 30)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      rvprop: 'content',
      rvslots: 'main',
      redirects: '1',
      format: 'json',
      titles: chunk.join('|'),
    })
    const json = await fetchJson(`${base}?${params}`)
    const pages = Object.values(json.query?.pages || {})
    for (const p of pages) {
      if (p.missing) continue
      const text = p.revisions?.[0]?.slots?.main?.['*'] || ''
      if (p.title) map.set(p.title, text)
    }
  }
  return map
}

async function fetchImageUrls(base, fileNames) {
  const urlMap = new Map()
  const uniq = [...new Set(fileNames.map((n) => `File:${n}`))]
  for (let i = 0; i < uniq.length; i += 30) {
    const chunk = uniq.slice(i, i + 30)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'imageinfo',
      iiprop: 'url',
      format: 'json',
      titles: chunk.join('|'),
    })
    const json = await fetchJson(`${base}?${params}`)
    const pages = Object.values(json.query?.pages || {})
    for (const p of pages) {
      const url = p.imageinfo?.[0]?.url
      const title = String(p.title || '').replace(/^File:/i, '')
      if (url && title) urlMap.set(title.toLowerCase(), url)
    }
  }
  return urlMap
}

function parseAbility(wikitext) {
  const sec = extractSection(wikitext, '角色能力')
  if (!sec) return ''
  const lines = sec
    .split(/\n+/)
    .map((l) => stripWikitext(l.replace(/^[*•#:;\s]+/, '')))
    .filter((l) => l && !l.startsWith('“') && !l.startsWith('"'))
  return lines[0] || stripWikitext(sec)
}

function parseReminders(wikitext) {
  const sec = extractSection(wikitext, '提示标记')
  if (!sec) return []
  const out = []
  const re = /'''([^']{1,16})'''/g
  let m
  while ((m = re.exec(sec)) !== null) {
    const label = m[1].trim()
    if (label && !out.includes(label)) out.push(label)
  }
  return out.slice(0, 8)
}

function parseFirstOtherNightHint(wikitext) {
  const runSec = extractSection(wikitext, '运作方式')
  if (!runSec) return { firstNight: 0, otherNight: 0 }
  const first = /首个夜晚|第一个夜晚/.test(runSec) ? 1 : 0
  const other = /每个夜晚|其他夜晚/.test(runSec) ? 1 : 0
  return { firstNight: first, otherNight: other }
}

function parseEnglishName(wikitext) {
  const m = String(wikitext || '').match(/英文名[：:]\s*([A-Za-z0-9 '&.,-]+)/)
  return m ? m[1].trim() : ''
}

const KNOWN_EN_IDS = {
  末日预言者: { id: 'doomsayer', name: 'Doomsayer' },
  玩具匠: { id: 'toymaker', name: 'Toymaker' },
  天使: { id: 'angel', name: 'Angel' },
  佛教徒: { id: 'buddhist', name: 'Buddhist' },
  革命者: { id: 'revolutionary', name: 'Revolutionary' },
  地狱图书管理员: { id: 'hellslibrarian', name: "Hell's Librarian" },
  说谎者: { id: 'fibbin', name: 'Fibbin' },
  公爵夫人: { id: 'duchess', name: 'Duchess' },
  摆渡人: { id: 'ferryman', name: 'Ferryman' },
  哨兵: { id: 'sentinel', name: 'Sentinel' },
  提琴手: { id: 'fiddler', name: 'Fiddler' },
  象牙之灵: { id: 'spiritofivory', name: 'Spirit of Ivory' },
  灯神: { id: 'djinn', name: 'Djinn' },
  私货商人: { id: 'bootlegger', name: 'Bootlegger' },
  暴风捕手: { id: 'stormcatcher', name: 'Storm Catcher' },
  园丁: { id: 'gardener', name: 'Gardener' },
  遗忘之门: { id: 'tor', name: 'Tor' },
  首席律师: { id: 'bigwig', name: 'Big Wig' },
  异术士: { id: 'zenomancer', name: 'Zenomancer' },
  印度教教徒: { id: 'hindu', name: 'Hindu' },
  讷神: { id: 'godofug', name: 'God of Ug' },
  教皇: { id: 'pope', name: 'Pope' },
  诡诈杰克: { id: 'knaves', name: 'Knaves' },
  腹语师: { id: 'ventriloquist', name: 'Ventriloquist' },
}

const FALLBACK_EN_ABILITIES = {
  doomsayer: 'If 4 or more players live, each living player may publicly choose (once per game) that a player of their own alignment dies.',
  toymaker: 'The Demon may choose not to attack & must do this at least once per game. Evil players get normal starting info.',
  angel: 'Something bad might happen to whoever is most responsible for the death of a new player.',
  buddhist: 'For the first 2 minutes of each day, veteran players may not talk.',
  revolutionary: '2 neighbors are known to be the same alignment. Once per game, one of them registers falsely.',
  hellslibrarian: 'Something bad might happen to whoever talks when the Storyteller has asked for silence.',
  fibbin: 'Once per game, 1 good player might get incorrect information.',
  duchess: 'Each day, 3 players may choose to visit you. At night*, each visitor learns how many visitors are evil, but 1 gets false info.',
  ferryman: 'On the final day, all dead players regain their vote token.',
  sentinel: 'There might be 1 extra or 1 fewer Outsider in play.',
  fiddler: 'Once per game, the Demon secretly chooses an opposing player: all players choose which of these 2 players win.',
  spiritofivory: 'There cannot be more than 1 extra evil player.',
  djinn: 'Use the Djinn’s special rule. All players know what it is.',
  bootlegger: 'This script has homebrew characters or rules.',
  stormcatcher: 'Name a good character. If in play, they can only die by execution, but evil players learn which player it is.',
  gardener: 'The Storyteller assigns 1 or more players’ characters.',
  tor: 'Players don’t know their character or alignment. They learn them when they die.',
  bigwig: 'Each nominee chooses a player: until voting, only they may speak & they are mad the nominee is good, or they might die.',
  zenomancer: 'One or more players each have a goal. When achieved, that player learns a piece of true info.',
  hindu: 'The first 4 players to die are immediately reincarnated as Travellers of the same alignment.',
  godofug: 'One player, each night, might become the God of Ug.',
  pope: 'There are duplicate good characters in play. They might also be bluffs.',
  knaves: 'There is an extra Outsider that might be in play. Each night, a player might change alignment.',
  ventriloquist: 'If a player is mad as a new character during nominations, they might be executed.',
}

async function main() {
  const indexMap = await fetchWikitextBatch(
    CN_API_BASE,
    SPECIAL_PAGES.map((p) => p.title),
  )

  const discovered = []
  for (const sp of SPECIAL_PAGES) {
    const wt = indexMap.get(sp.title) || ''
    const items = parseGalleryEntries(wt)
    for (const item of items) {
      discovered.push({ ...item, team: sp.team })
    }
  }

  console.log(`Discovered ${discovered.length} special roles from CN wiki.`)

  const roleWikitext = await fetchWikitextBatch(
    CN_API_BASE,
    discovered.map((d) => d.name),
  )

  // Also try fetching exact icon URLs from CN wiki
  const fileNames = discovered.map((d) => d.fileName)
  const imageUrlMap = await fetchImageUrls(CN_API_BASE, fileNames).catch(() => new Map())

  const roles = []
  const enOverlay = {}

  for (const d of discovered) {
    const wt = roleWikitext.get(d.name) || ''
    const known = KNOWN_EN_IDS[d.name]
    const parsedEn = parseEnglishName(wt)
    const id = known?.id || normalizeId(parsedEn || d.guessedId)
    const ability = parseAbility(wt)
    const reminders = parseReminders(wt)
    const nightHints = parseFirstOtherNightHint(wt)
    const imageUrl =
      imageUrlMap.get(d.fileName.toLowerCase()) ||
      imageUrlMap.get(d.fileName.replace(/\s+/g, '_').toLowerCase()) ||
      ''

    roles.push({
      id,
      name: d.name,
      enName: known?.name || parsedEn || d.guessedId,
      team: d.team,
      edition: d.team === 'loric' ? '奇遇角色' : '传奇角色',
      ability,
      reminders,
      imageUrl,
      firstNight: nightHints.firstNight,
      otherNight: nightHints.otherNight,
    })

    enOverlay[id] = {
      name: known?.name || parsedEn || d.name,
      team: d.team,
      edition: d.team === 'loric' ? 'Loric' : 'Fabled',
      ability: FALLBACK_EN_ABILITIES[id] || ability,
    }
  }

  // Try enriching English overlay from official EN wiki if accessible
  try {
    const enTitles = Object.values(enOverlay).map((e) => e.name)
    const enPages = await fetchWikitextBatch(EN_API_BASE, enTitles)
    for (const [id, entry] of Object.entries(enOverlay)) {
      const wt = enPages.get(entry.name)
      if (!wt) continue
      const summaryMatch = wt.match(/\{\{[^}]*ability\s*=\s*([^|\n}]+)/i)
      if (summaryMatch && summaryMatch[1].trim()) {
        entry.ability = stripWikitext(summaryMatch[1].trim())
      }
      enOverlay[id] = entry
    }
  } catch (err) {
    console.log(`EN wiki overlay skipped (${err.message}); using built-in EN fallbacks.`)
  }

  roles.sort((a, b) => {
    if (a.team !== b.team) return a.team === 'fabled' ? -1 : 1
    return a.id.localeCompare(b.id)
  })

  const generatedAt = new Date().toISOString()
  await fs.writeFile(
    OUT_ZH,
    JSON.stringify(
      {
        source: CN_API_BASE,
        generatedAt,
        roleCount: roles.length,
        roles,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  )
  await fs.writeFile(
    OUT_EN,
    JSON.stringify(
      {
        source: EN_API_BASE,
        generatedAt,
        roleCount: Object.keys(enOverlay).length,
        roles: enOverlay,
      },
      null,
      2,
    ) + '\n',
    'utf8',
  )
  console.log(`Wrote ${roles.length} roles to ${OUT_ZH} and ${OUT_EN}.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
