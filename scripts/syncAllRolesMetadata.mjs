#!/usr/bin/env node
/**
 * Sync official Chinese/English role icon URLs and night-order numbers
 * (`firstNight` / `otherNight`) for all 205 roles in `src/data/wikiRoleIndex.json`.
 *
 * Strategy:
 *  - Keep the 94 core roles from `src/data/officialScripts.json` authoritative
 *    (their existing imageUrl/firstNight/otherNight are NOT overwritten).
 *  - Chinese `imageUrl`: resolved from `https://clocktower-wiki.gstonegames.com/api.php`
 *    gallery files (`镇民` / `外来者` / `爪牙` / `恶魔` / `旅行者` / `华灯初上` / `山雨欲来`).
 *  - English `imageUrl`: resolved from `https://wiki.bloodontheclocktower.com/api.php`
 *    (`File:Icon_<id>.png`, with page-image fallback for non-standard names).
 *  - `firstNight` / `otherNight`: fetched from `bra1n/townsquare` `roles.json` for
 *    international experimental/traveler roles, and from `clocktower-wiki.gstonegames.com`
 *    official night-order tables (interpolated onto the same positive real-number scale
 *    as `officialScripts.json` using adjacent known roles). Unverified roles remain unset.
 *
 * Usage: NODE_USE_ENV_PROXY=1 node scripts/syncAllRolesMetadata.mjs
 */

import fs from 'node:fs/promises'
import path from 'node:path'

const CN_WIKI_API = 'https://clocktower-wiki.gstonegames.com/api.php'
const EN_WIKI_API = 'https://wiki.bloodontheclocktower.com/api.php'
const TOWNSQUARE_ROLES_URL =
  'https://raw.githubusercontent.com/bra1n/townsquare/main/src/roles.json'

const ROOT = process.cwd()
const OFFICIAL_SCRIPTS_ZH_PATH = path.resolve(ROOT, 'src/data/officialScripts.json')
const WIKI_INDEX_ZH_PATH = path.resolve(ROOT, 'src/data/wikiRoleIndex.json')
const WIKI_INDEX_EN_PATH = path.resolve(ROOT, 'src/data/wikiRoleIndex.en.json')

const CN_ONLY_EDITIONS = new Set(['华灯初上', '山雨欲来', '按牛涌动'])
const CN_GALLERY_PAGES = ['镇民', '外来者', '爪牙', '恶魔', '旅行者', '华灯初上', '山雨欲来']

function cleanId(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function normName(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s·・•_\-—–"'“”‘’()（）[\]【】{}《》]/g, '')
}

async function fetchJson(url) {
  const isCnWiki = url.startsWith(CN_WIKI_API)
  const res = await fetch(
    url,
    isCnWiki ? undefined : { headers: { 'User-Agent': 'BOTC-Replay-Player/1.0' } },
  )
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`)
  }
  return res.json()
}

async function writeJsonLf(targetPath, obj) {
  const json = `${JSON.stringify(obj, null, 2)}\n`
  await fs.writeFile(targetPath, json.replace(/\r\n/g, '\n'), 'utf8')
}

async function fetchCnWikitextBatch(titles) {
  const result = new Map()
  for (let i = 0; i < titles.length; i += 40) {
    const batch = titles.slice(i, i + 40)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'revisions',
      rvprop: 'content',
      rvslots: 'main',
      redirects: '1',
      format: 'json',
      titles: batch.join('|'),
    })
    const data = await fetchJson(`${CN_WIKI_API}?${params.toString()}`)
    const redirects = new Map()
    for (const r of data.query?.redirects ?? []) redirects.set(r.from, r.to)
    const byTitle = new Map()
    for (const page of Object.values(data.query?.pages ?? {})) {
      if (!page || page.missing !== undefined) continue
      const content =
        page.revisions?.[0]?.slots?.main?.['*'] ??
        page.revisions?.[0]?.['*'] ??
        ''
      byTitle.set(page.title, content)
    }
    for (const req of batch) {
      const resolved = redirects.get(req) ?? req
      if (byTitle.has(resolved)) result.set(req, byTitle.get(resolved))
    }
  }
  return result
}

function parseCnGalleryFileStems(wikitext) {
  const hits = []
  const re = /File:([^|\]]+?\.(?:png|jpg|jpeg|webp))\|[^[]*\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/gi
  for (const line of wikitext.split(/\r?\n/)) {
    let m
    re.lastIndex = 0
    while ((m = re.exec(line)) !== null) {
      const fileName = m[1].trim()
      const name = m[2].trim()
      if (!name || name.includes(':')) continue
      const stem = fileName.replace(/\.(?:png|jpg|jpeg|webp)$/i, '')
      hits.push({ fileTitle: `File:${fileName}`, stemId: cleanId(stem), name })
    }
  }
  return hits
}

async function fetchCnFileUrls(fileTitles) {
  const urlByTitle = new Map()
  const unique = Array.from(new Set(fileTitles))
  for (let i = 0; i < unique.length; i += 40) {
    const batch = unique.slice(i, i + 40)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'imageinfo',
      iiprop: 'url',
      format: 'json',
      titles: batch.join('|'),
    })
    const data = await fetchJson(`${CN_WIKI_API}?${params.toString()}`)
    const normalized = new Map()
    for (const n of data.query?.normalized ?? []) normalized.set(n.to, n.from)
    for (const page of Object.values(data.query?.pages ?? {})) {
      if (!page || page.missing !== undefined) continue
      const url = page.imageinfo?.[0]?.url
      if (!url) continue
      urlByTitle.set(page.title, url)
      const orig = normalized.get(page.title)
      if (orig) urlByTitle.set(orig, url)
    }
  }
  return urlByTitle
}

async function fetchCnRolePageImages(roleNames) {
  const urlByName = new Map()
  const unique = Array.from(new Set(roleNames))
  for (let i = 0; i < unique.length; i += 25) {
    const batch = unique.slice(i, i + 25)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'images',
      imlimit: '100',
      redirects: '1',
      format: 'json',
      titles: batch.join('|'),
    })
    const data = await fetchJson(`${CN_WIKI_API}?${params.toString()}`)
    const redirects = new Map()
    for (const r of data.query?.redirects ?? []) redirects.set(r.from, r.to)
    const candidateByReq = new Map()
    for (const page of Object.values(data.query?.pages ?? {})) {
      if (!page || page.missing !== undefined) continue
      const imgs = (page.images ?? [])
        .map((x) => x.title)
        .filter((t) => /\.(?:png|jpg|jpeg|webp)$/i.test(t) && !/Logo|Banner|Background|Button|Icon_?(?:good|evil|townsfolk|outsider|minion|demon|traveler)|提示标记|标记/i.test(t))
      if (imgs.length > 0) {
        candidateByReq.set(page.title, imgs[0])
      }
    }
    const toLookup = []
    const reqToFile = new Map()
    for (const req of batch) {
      const resolved = redirects.get(req) ?? req
      const f = candidateByReq.get(resolved)
      if (f) {
        reqToFile.set(req, f)
        toLookup.push(f)
      }
    }
    if (toLookup.length > 0) {
      const urlMap = await fetchCnFileUrls(toLookup)
      for (const [req, f] of reqToFile.entries()) {
        const u = urlMap.get(f)
        if (u) urlByName.set(req, u)
      }
    }
  }
  return urlByName
}

async function fetchEnWikiIconUrls(roleIds, enNameById) {
  const urlsById = new Map()
  const unique = Array.from(new Set(roleIds))
  for (let i = 0; i < unique.length; i += 40) {
    const batch = unique.slice(i, i + 40).map((id) => `File:Icon_${id}.png`)
    const params = new URLSearchParams({
      action: 'query',
      prop: 'imageinfo',
      iiprop: 'url',
      format: 'json',
      titles: batch.join('|'),
    })
    const data = await fetchJson(`${EN_WIKI_API}?${params.toString()}`)
    for (const page of Object.values(data.query?.pages ?? {})) {
      const m = page.title?.match(/^File:Icon (\w+)\.png$/i)
      const imageUrl = page.imageinfo?.[0]?.url
      if (m && imageUrl) {
        urlsById.set(cleanId(m[1]), imageUrl)
      }
    }
  }

  // Fallback for missing English icons via exact role page image list
  const missing = unique.filter((id) => !urlsById.has(id) && enNameById.get(id))
  if (missing.length > 0) {
    const titles = missing.map((id) => enNameById.get(id).replace(/\s+/g, '_'))
    const params = new URLSearchParams({
      action: 'query',
      prop: 'images',
      imlimit: '100',
      redirects: '1',
      format: 'json',
      titles: titles.join('|'),
    })
    const data = await fetchJson(`${EN_WIKI_API}?${params.toString()}`)
    const fileTitles = []
    const fileToId = new Map()
    for (const page of Object.values(data.query?.pages ?? {})) {
      if (!page || page.missing !== undefined) continue
      const matchId = missing.find(
        (id) => normName(enNameById.get(id)) === normName(page.title),
      )
      if (!matchId) continue
      const iconFile = (page.images ?? [])
        .map((x) => x.title)
        .find((t) => /^File:Icon_/i.test(t) && /\.png$/i.test(t))
      if (iconFile) {
        fileTitles.push(iconFile)
        fileToId.set(iconFile, matchId)
      }
    }
    if (fileTitles.length > 0) {
      const params2 = new URLSearchParams({
        action: 'query',
        prop: 'imageinfo',
        iiprop: 'url',
        format: 'json',
        titles: Array.from(new Set(fileTitles)).join('|'),
      })
      const data2 = await fetchJson(`${EN_WIKI_API}?${params2.toString()}`)
      const normalized = new Map()
      for (const n of data2.query?.normalized ?? []) normalized.set(n.to, n.from)
      for (const page of Object.values(data2.query?.pages ?? {})) {
        const u = page.imageinfo?.[0]?.url
        if (!u) continue
        const id = fileToId.get(page.title) ?? fileToId.get(normalized.get(page.title))
        if (id) urlsById.set(id, u)
      }
    }
  }

  return urlsById
}

/**
 * Search Chinese Clocktower Wiki for night-order pages and parse ordered role lists.
 */
async function fetchCnNightOrderLists(roleNameToId, validRoleIds) {
  const pageTitles = ['夜晚行动顺序一览']
  const pages = await fetchCnWikitextBatch(pageTitles)
  const orderedFirst = []
  const orderedOther = []

  const parseList = (text) => {
    const ids = []
    const seen = new Set()
    const fileLinkRe = /\[\[File:([^|\]]+?)\.(?:png|jpg|jpeg|webp)\|[^[]*link=([^|\]]+)/gi
    let m
    while ((m = fileLinkRe.exec(text)) !== null) {
      const stemId = cleanId(m[1])
      const linkName = normName(m[2])
      const id =
        (validRoleIds.has(stemId) ? stemId : undefined) ??
        roleNameToId.get(linkName)
      if (id && !seen.has(id)) {
        seen.add(id)
        ids.push(id)
      }
    }
    return ids
  }

  for (const [, content] of pages.entries()) {
    const hasFirstSec = /==\s*首个夜晚\s*==/.exec(content)
    const hasOtherSec = /==\s*(?:其他|其它)夜晚\s*==/.exec(content)
    if (hasFirstSec && hasOtherSec) {
      const firstBlock =
        hasFirstSec.index < hasOtherSec.index
          ? content.slice(hasFirstSec.index, hasOtherSec.index)
          : content.slice(hasFirstSec.index)
      const otherBlock =
        hasOtherSec.index < hasFirstSec.index
          ? content.slice(hasOtherSec.index, hasFirstSec.index)
          : content.slice(hasOtherSec.index)
      const f = parseList(firstBlock)
      const o = parseList(otherBlock)
      if (f.length > orderedFirst.length) orderedFirst.splice(0, orderedFirst.length, ...f)
      if (o.length > orderedOther.length) orderedOther.splice(0, orderedOther.length, ...o)
    }
  }

  return { orderedFirst, orderedOther, pagesChecked: pageTitles }
}

/**
 * Map an ordered list of role IDs onto positive numeric values anchored to known core values.
 */
function interpolateNightOrder(orderedIds, anchorMap) {
  const result = new Map()
  if (orderedIds.length === 0) return result

  // Find indices with known anchor values (strictly non-decreasing anchors kept)
  const anchors = []
  let maxVal = 0
  for (let i = 0; i < orderedIds.length; i++) {
    const v = anchorMap.get(orderedIds[i])
    if (typeof v === 'number' && v > 0 && v >= maxVal) {
      anchors.push({ idx: i, val: v })
      maxVal = v
    }
  }
  if (anchors.length === 0) return result

  // Before first anchor
  const firstAnchor = anchors[0]
  for (let i = 0; i < firstAnchor.idx; i++) {
    const step = firstAnchor.val / (firstAnchor.idx + 1)
    result.set(orderedIds[i], Number((step * (i + 1)).toFixed(2)))
  }

  // Between anchors
  for (let a = 0; a < anchors.length - 1; a++) {
    const left = anchors[a]
    const right = anchors[a + 1]
    const gap = right.idx - left.idx
    for (let i = left.idx + 1; i < right.idx; i++) {
      const offset = i - left.idx
      const val =
        right.val === left.val
          ? left.val
          : left.val + ((right.val - left.val) * offset) / gap
      result.set(orderedIds[i], Number(val.toFixed(2)))
    }
  }

  // After last anchor
  const lastAnchor = anchors[anchors.length - 1]
  for (let i = lastAnchor.idx + 1; i < orderedIds.length; i++) {
    result.set(orderedIds[i], Number((lastAnchor.val + (i - lastAnchor.idx)).toFixed(2)))
  }

  return result
}

async function main() {
  const [officialZh, wikiZh, wikiEn, townsquareRoles] = await Promise.all([
    fs.readFile(OFFICIAL_SCRIPTS_ZH_PATH, 'utf8').then(JSON.parse),
    fs.readFile(WIKI_INDEX_ZH_PATH, 'utf8').then(JSON.parse),
    fs.readFile(WIKI_INDEX_EN_PATH, 'utf8').then(JSON.parse),
    fetchJson(TOWNSQUARE_ROLES_URL),
  ])

  const coreById = new Map()
  for (const ed of officialZh.editions) {
    for (const r of ed.roles) {
      const id = cleanId(r.id)
      if (!coreById.has(id)) coreById.set(id, r)
    }
  }

  const tsById = new Map()
  for (const r of townsquareRoles) {
    const id = cleanId(r.id)
    if (id && !tsById.has(id)) tsById.set(id, r)
  }

  // 1. Fetch Chinese gallery pages & resolve image URLs
  console.log('Fetching CN Wiki gallery pages...')
  const galleryPages = await fetchCnWikitextBatch(CN_GALLERY_PAGES)
  const fileTitleByRoleId = new Map()
  const fileTitleByRoleName = new Map()
  for (const [, content] of galleryPages.entries()) {
    for (const hit of parseCnGalleryFileStems(content)) {
      if (hit.stemId && !fileTitleByRoleId.has(hit.stemId)) {
        fileTitleByRoleId.set(hit.stemId, hit.fileTitle)
      }
      const nk = normName(hit.name)
      if (nk && !fileTitleByRoleName.has(nk)) {
        fileTitleByRoleName.set(nk, hit.fileTitle)
      }
    }
  }

  const neededCnFiles = []
  const roleIdToCnFile = new Map()
  for (const r of wikiZh.roles) {
    const id = cleanId(r.id)
    if (coreById.has(id)) continue
    const f = fileTitleByRoleId.get(id) ?? fileTitleByRoleName.get(normName(r.name))
    if (f) {
      roleIdToCnFile.set(id, f)
      neededCnFiles.push(f)
    }
  }

  console.log(`Resolving ${neededCnFiles.length} CN Wiki image URLs...`)
  const cnUrlByFile = await fetchCnFileUrls(neededCnFiles)
  const cnImageById = new Map()
  const missingCnImageNames = []
  for (const r of wikiZh.roles) {
    const id = cleanId(r.id)
    if (coreById.has(id)) continue
    const f = roleIdToCnFile.get(id)
    const url = f ? cnUrlByFile.get(f) : undefined
    if (url) {
      cnImageById.set(id, url)
    } else {
      missingCnImageNames.push(r.name)
    }
  }

  if (missingCnImageNames.length > 0) {
    console.log(`Fallback lookup for ${missingCnImageNames.length} missing CN icons:`, missingCnImageNames)
    const fallbackUrls = await fetchCnRolePageImages(missingCnImageNames)
    for (const r of wikiZh.roles) {
      const id = cleanId(r.id)
      if (coreById.has(id) || cnImageById.has(id)) continue
      const u = fallbackUrls.get(r.name)
      if (u) cnImageById.set(id, u)
    }
  }

  // 2. Fetch English Wiki icon URLs for international (non-CN-only) non-core roles
  const enTargetIds = []
  const enNameById = new Map()
  for (const r of wikiZh.roles) {
    const id = cleanId(r.id)
    if (coreById.has(id)) continue
    if (CN_ONLY_EDITIONS.has(r.edition)) continue
    enTargetIds.push(id)
    if (wikiEn.roles[id]?.name) enNameById.set(id, wikiEn.roles[id].name)
  }
  console.log(`Resolving ${enTargetIds.length} EN Wiki icon URLs...`)
  const enImageById = await fetchEnWikiIconUrls(enTargetIds, enNameById)

  // 3. Resolve night order from Townsquare + CN Wiki official night-order pages
  const roleNameToId = new Map()
  for (const r of wikiZh.roles) {
    const id = cleanId(r.id)
    roleNameToId.set(normName(r.name), id)
    for (const alias of r.aliases ?? []) {
      roleNameToId.set(normName(alias), id)
    }
  }

  const coreFirstAnchor = new Map()
  const coreOtherAnchor = new Map()
  for (const [id, r] of coreById.entries()) {
    if (typeof r.firstNight === 'number' && r.firstNight > 0) coreFirstAnchor.set(id, r.firstNight)
    if (typeof r.otherNight === 'number' && r.otherNight > 0) coreOtherAnchor.set(id, r.otherNight)
  }

  console.log('Searching CN Wiki night-order pages...')
  const validRoleIds = new Set(wikiZh.roles.map((r) => cleanId(r.id)))
  const cnNightOrder = await fetchCnNightOrderLists(roleNameToId, validRoleIds)
  console.log(
    `CN night-order pages checked (${cnNightOrder.pagesChecked.join(', ') || 'none'}): first=${cnNightOrder.orderedFirst.length}, other=${cnNightOrder.orderedOther.length}`,
  )

  const cnFirstMap = interpolateNightOrder(cnNightOrder.orderedFirst, coreFirstAnchor)
  const cnOtherMap = interpolateNightOrder(cnNightOrder.orderedOther, coreOtherAnchor)

  // Merge back into wikiRoleIndex.json & wikiRoleIndex.en.json without touching core 94 roles
  let cnImgAdded = 0
  let enImgAdded = 0
  let firstNightAdded = 0
  let otherNightAdded = 0
  const stillMissingCnImg = []
  const stillMissingEnImg = []
  const nightCoverage = { first: [], other: [], neither: [] }

  for (const r of wikiZh.roles) {
    const id = cleanId(r.id)
    if (coreById.has(id)) continue

    const cnImg = cnImageById.get(id)
    if (cnImg) {
      r.imageUrl = cnImg
      cnImgAdded += 1
    } else {
      stillMissingCnImg.push(`${r.id}:${r.name}`)
    }

    const ts = tsById.get(id)
    const fn =
      typeof ts?.firstNight === 'number' && ts.firstNight > 0
        ? ts.firstNight
        : cnFirstMap.get(id)
    const on =
      typeof ts?.otherNight === 'number' && ts.otherNight > 0
        ? ts.otherNight
        : cnOtherMap.get(id)

    if (typeof fn === 'number' && fn > 0) {
      r.firstNight = fn
      firstNightAdded += 1
      nightCoverage.first.push(id)
    } else {
      delete r.firstNight
    }
    if (typeof on === 'number' && on > 0) {
      r.otherNight = on
      otherNightAdded += 1
      nightCoverage.other.push(id)
    } else {
      delete r.otherNight
    }
    if (!(typeof fn === 'number' && fn > 0) && !(typeof on === 'number' && on > 0)) {
      nightCoverage.neither.push(`${r.id}:${r.name}`)
    }

    if (!CN_ONLY_EDITIONS.has(r.edition)) {
      const enImg = enImageById.get(id)
      if (enImg && wikiEn.roles[id]) {
        wikiEn.roles[id].imageUrl = enImg
        enImgAdded += 1
      } else {
        stillMissingEnImg.push(`${r.id}:${r.name}`)
      }
    }
  }

  await writeJsonLf(WIKI_INDEX_ZH_PATH, wikiZh)
  await writeJsonLf(WIKI_INDEX_EN_PATH, wikiEn)

  console.log('\n=== Summary ===')
  console.log(`Non-core roles processed: ${wikiZh.roles.length - coreById.size}`)
  console.log(`CN imageUrl added: ${cnImgAdded} (missing: ${stillMissingCnImg.length})`)
  if (stillMissingCnImg.length) console.log('  missing CN img:', stillMissingCnImg)
  console.log(`EN imageUrl added: ${enImgAdded}/${enTargetIds.length} (missing: ${stillMissingEnImg.length})`)
  if (stillMissingEnImg.length) console.log('  missing EN img:', stillMissingEnImg)
  console.log(`Night order added: firstNight=${firstNightAdded}, otherNight=${otherNightAdded}, passive/no-night-order=${nightCoverage.neither.length}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
