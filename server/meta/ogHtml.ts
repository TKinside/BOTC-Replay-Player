export interface OgMetaPayload {
  title: string
  description: string
  urlPath?: string
  type?: 'website' | 'article' | 'profile'
}

export interface ShareOgInfoInput {
  slug: string
  kind: 'match' | 'script'
  title: string | null
  scriptName: string
  scriptVersion: string | null
  hasPasscode: boolean
  authorDisplayName: string | null
  playerCount: number | null
  winner: string | null
}

export interface ProfileOgInfoInput {
  handle: string
  displayName: string
  bio: string
  publicMatchCount: number
  publicScriptCount: number
}

const DEFAULT_SITE_NAME = "说书人手札 · Storyteller's Folio"

/** Escape text nodes inserted into HTML `<title>` or element bodies. */
export function escapeHtmlText(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** Escape attribute values inserted into double-quoted HTML attributes. */
export function escapeHtmlAttr(raw: string): string {
  return escapeHtmlText(raw)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/[\r\n]+/g, ' ')
}

function clampText(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen - 1).trim()}…`
}

function formatWinnerLabel(winner: string | null): string | null {
  if (winner === 'good') return '善良获胜'
  if (winner === 'evil') return '邪恶获胜'
  return null
}

/** Build OG metadata for a public or passcode-protected share link without leaking locked details. */
export function buildShareOgMeta(info: ShareOgInfoInput): OgMetaPayload {
  const scriptLabel = info.scriptVersion
    ? `${info.scriptName} (${info.scriptVersion})`
    : info.scriptName || '未命名剧本'
  const baseTitle = info.title?.trim() || scriptLabel
  const suffix = info.kind === 'script' ? '剧本分享' : '对局复盘'
  const title = clampText(`${baseTitle} · ${suffix} — ${DEFAULT_SITE_NAME}`, 110)

  if (info.hasPasscode) {
    return {
      title,
      description: clampText(`剧本：${scriptLabel} · 该分享已设置访问口令，输入口令后查看完整内容。`, 160),
      urlPath: `/s/${encodeURIComponent(info.slug)}`,
      type: 'article',
    }
  }

  const parts: string[] = [`剧本：${scriptLabel}`]
  if (info.kind === 'match') {
    if (info.playerCount && info.playerCount > 0) parts.push(`${info.playerCount}人局`)
    const winLabel = formatWinnerLabel(info.winner)
    if (winLabel) parts.push(winLabel)
  }
  if (info.authorDisplayName?.trim()) {
    parts.push(`说书人：${info.authorDisplayName.trim()}`)
  }
  parts.push('点击查看完整复盘与演进回放')

  return {
    title,
    description: clampText(parts.join(' · '), 160),
    urlPath: `/s/${encodeURIComponent(info.slug)}`,
    type: 'article',
  }
}

/** Build OG metadata for a strictly public storyteller profile page. */
export function buildProfileOgMeta(info: ProfileOgInfoInput): OgMetaPayload {
  const title = clampText(`${info.displayName} (@${info.handle}) — ${DEFAULT_SITE_NAME}`, 110)
  const parts: string[] = []
  if (info.bio.trim()) {
    parts.push(info.bio.trim())
  }
  parts.push(`公开对局 ${info.publicMatchCount} 场 · 公开剧本 ${info.publicScriptCount} 套`)
  return {
    title,
    description: clampText(parts.join(' · '), 160),
    urlPath: `/u/${encodeURIComponent(info.handle)}`,
    type: 'profile',
  }
}

/** Inject escaped `<title>`, `description`, and OpenGraph tags into the SPA `index.html` template. */
export function injectOgMetaIntoHtml(
  templateHtml: string,
  meta: OgMetaPayload | null,
  origin?: string | null,
): string {
  if (!meta) return templateHtml

  const safeTitle = escapeHtmlText(meta.title)
  const safeTitleAttr = escapeHtmlAttr(meta.title)
  const safeDescAttr = escapeHtmlAttr(meta.description)
  const ogType = meta.type ?? 'website'

  const tags: string[] = [
    `<meta name="description" content="${safeDescAttr}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(DEFAULT_SITE_NAME)}" />`,
    `<meta property="og:type" content="${ogType}" />`,
    `<meta property="og:title" content="${safeTitleAttr}" />`,
    `<meta property="og:description" content="${safeDescAttr}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${safeTitleAttr}" />`,
    `<meta name="twitter:description" content="${safeDescAttr}" />`,
  ]

  if (origin && meta.urlPath) {
    const cleanOrigin = origin.replace(/\/+$/, '')
    const fullUrl = `${cleanOrigin}${meta.urlPath}`
    tags.push(`<meta property="og:url" content="${escapeHtmlAttr(fullUrl)}" />`)
  }

  let html = templateHtml
  if (/<title>[^<]*<\/title>/i.test(html)) {
    html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${safeTitle}</title>`)
  } else {
    tags.unshift(`<title>${safeTitle}</title>`)
  }

  html = html.replace(/<meta\s+name="description"[^>]*>/gi, '')

  const injectedBlock = `\n    ${tags.join('\n    ')}\n  `
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, () => `${injectedBlock}</head>`)
  }
  return html
}
