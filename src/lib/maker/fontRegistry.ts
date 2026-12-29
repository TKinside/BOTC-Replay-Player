import type { MakerCustomFontAsset } from './types'

export interface MakerFontOption {
  id: string
  labelZh: string
  labelEn: string
  family: string
  cssFallback: string
  kind: 'self-hosted' | 'system'
  url?: string
  format?: 'woff2' | 'truetype' | 'opentype'
  mime?: string
}

const BASE = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
  ? import.meta.env.BASE_URL
  : '/'

function joinBase(relPath: string): string {
  const cleanBase = BASE.endsWith('/') ? BASE : `${BASE}/`
  return `${cleanBase}${relPath.replace(/^\/+/, '')}`
}

/**
 * 8 self-hosted SIL OFL fonts (zero external CDN requests) + 5 classic system font stacks.
 * Self-hosted fonts are lazy-loaded only when selected in `/maker`.
 */
export const MAKER_FONTS: readonly MakerFontOption[] = [
  {
    id: 'ma-shan-zheng',
    labelZh: '马善政毛笔楷书',
    labelEn: 'Ma Shan Zheng',
    family: 'MakerMaShanZheng',
    cssFallback: 'KaiTi, serif',
    kind: 'self-hosted',
    url: joinBase('fonts/maker/MaShanZheng-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'zhi-mang-xing',
    labelZh: '志莽行书',
    labelEn: 'Zhi Mang Xing',
    family: 'MakerZhiMangXing',
    cssFallback: 'KaiTi, serif',
    kind: 'self-hosted',
    url: joinBase('fonts/zhi-mang-xing-zh-400.woff2'),
    format: 'woff2',
    mime: 'font/woff2',
  },
  {
    id: 'long-cang',
    labelZh: '龙藏体',
    labelEn: 'Long Cang',
    family: 'MakerLongCang',
    cssFallback: 'KaiTi, serif',
    kind: 'self-hosted',
    url: joinBase('fonts/maker/LongCang-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'liu-jian-mao-cao',
    labelZh: '流江毛草',
    labelEn: 'Liu Jian Mao Cao',
    family: 'MakerLiuJianMaoCao',
    cssFallback: 'cursive, serif',
    kind: 'self-hosted',
    url: joinBase('fonts/maker/LiuJianMaoCao-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'zcool-xiaowei',
    labelZh: '站酷小薇体',
    labelEn: 'ZCOOL XiaoWei',
    family: 'MakerZCOOLXiaoWei',
    cssFallback: 'Songti SC, SimSun, serif',
    kind: 'self-hosted',
    url: joinBase('fonts/maker/ZCOOLXiaoWei-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'zcool-huangyou',
    labelZh: '站酷庆科黄油体',
    labelEn: 'ZCOOL HuangYou',
    family: 'MakerZCOOLHuangYou',
    cssFallback: 'sans-serif',
    kind: 'self-hosted',
    url: joinBase('fonts/maker/ZCOOLQingKeHuangYou-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'zcool-kuaile',
    labelZh: '站酷快乐体',
    labelEn: 'ZCOOL KuaiLe',
    family: 'MakerZCOOLKuaiLe',
    cssFallback: 'sans-serif',
    kind: 'self-hosted',
    url: joinBase('fonts/maker/ZCOOLKuaiLe-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'great-vibes',
    labelZh: 'Great Vibes 花体英文',
    labelEn: 'Great Vibes',
    family: 'MakerGreatVibes',
    cssFallback: 'Georgia, serif',
    kind: 'self-hosted',
    url: joinBase('fonts/great-vibes-latin-400.woff2'),
    format: 'woff2',
    mime: 'font/woff2',
  },
  {
    id: 'sys-song',
    labelZh: '典籍宋体',
    labelEn: 'Classic Songti',
    family: '"Songti SC", "Noto Serif SC", "STSong", "SimSun", Georgia, serif',
    cssFallback: 'serif',
    kind: 'system',
  },
  {
    id: 'sys-kai',
    labelZh: '经典楷体',
    labelEn: 'Classic Kaiti',
    family: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", serif',
    cssFallback: 'serif',
    kind: 'system',
  },
  {
    id: 'sys-fangsong',
    labelZh: '公文仿宋',
    labelEn: 'FangSong',
    family: '"STFangsong", "FangSong", "Songti SC", serif',
    cssFallback: 'serif',
    kind: 'system',
  },
  {
    id: 'sys-hei',
    labelZh: '现代黑体',
    labelEn: 'Modern Sans',
    family: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    cssFallback: 'sans-serif',
    kind: 'system',
  },
  {
    id: 'sys-garamond',
    labelZh: 'EB Garamond 衬线',
    labelEn: 'EB Garamond',
    family: '"EB Garamond", Georgia, "Songti SC", serif',
    cssFallback: 'serif',
    kind: 'system',
  },
]

const loadedFamilies = new Set<string>()
const loadingPromises = new Map<string, Promise<void>>()
const fontDataUrlCache = new Map<string, string>()

export function getMakerFontOption(fontId: string): MakerFontOption {
  return MAKER_FONTS.find((f) => f.id === fontId) ?? MAKER_FONTS[0]!
}

export function resolveFontFamilyCss(
  fontId: string,
  customFonts: readonly MakerCustomFontAsset[] = [],
): string {
  if (fontId.startsWith('custom:')) {
    const id = fontId.slice('custom:'.length)
    const found = customFonts.find((f) => f.id === id)
    if (found) return `"MakerCustom_${found.id}", "Songti SC", serif`
  }
  const opt = getMakerFontOption(fontId)
  if (opt.kind === 'system') return opt.family
  return `"${opt.family}", ${opt.cssFallback}`
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

export async function ensureMakerFontLoaded(
  fontId: string,
  customFonts: readonly MakerCustomFontAsset[] = [],
): Promise<void> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined') return

  if (fontId.startsWith('custom:')) {
    const id = fontId.slice('custom:'.length)
    const asset = customFonts.find((f) => f.id === id)
    if (!asset) return
    const family = `MakerCustom_${asset.id}`
    if (loadedFamilies.has(family)) return
    const existing = loadingPromises.get(family)
    if (existing) return existing
    const p = (async () => {
      const face = new FontFace(family, asset.buffer.slice(0))
      await face.load()
      document.fonts.add(face)
      loadedFamilies.add(family)
    })().finally(() => loadingPromises.delete(family))
    loadingPromises.set(family, p)
    return p
  }

  const opt = getMakerFontOption(fontId)
  if (opt.kind !== 'self-hosted' || !opt.url) return
  if (loadedFamilies.has(opt.family)) return
  const existing = loadingPromises.get(opt.family)
  if (existing) return existing

  const p = (async () => {
    const res = await fetch(opt.url!)
    if (!res.ok) throw new Error(`Failed to fetch font ${opt.id}: ${res.status}`)
    const buf = await res.arrayBuffer()
    const face = new FontFace(opt.family, buf)
    await face.load()
    document.fonts.add(face)
    loadedFamilies.add(opt.family)
    const mime = opt.mime || 'font/ttf'
    fontDataUrlCache.set(opt.id, `data:${mime};base64,${arrayBufferToBase64(buf)}`)
  })().finally(() => loadingPromises.delete(opt.family))
  loadingPromises.set(opt.family, p)
  return p
}

/** Returns inline `@font-face` CSS containing the active font binary for lossless image export. */
export async function buildEmbeddedFontFaceCss(
  fontId: string,
  customFonts: readonly MakerCustomFontAsset[] = [],
): Promise<string> {
  if (typeof window === 'undefined') return ''
  try {
    await ensureMakerFontLoaded(fontId, customFonts)
  } catch {
    return ''
  }

  if (fontId.startsWith('custom:')) {
    const id = fontId.slice('custom:'.length)
    const asset = customFonts.find((f) => f.id === id)
    if (!asset) return ''
    const fmt = asset.format === 'woff2' ? 'woff2' : asset.format === 'otf' ? 'opentype' : 'truetype'
    const dataUrl = `data:${asset.mime};base64,${arrayBufferToBase64(asset.buffer)}`
    return `@font-face { font-family: "MakerCustom_${asset.id}"; src: url("${dataUrl}") format("${fmt}"); font-display: swap; }`
  }

  const opt = getMakerFontOption(fontId)
  if (opt.kind !== 'self-hosted' || !opt.url) return ''
  let dataUrl = fontDataUrlCache.get(opt.id)
  if (!dataUrl) {
    try {
      const res = await fetch(opt.url)
      if (!res.ok) return ''
      const buf = await res.arrayBuffer()
      dataUrl = `data:${opt.mime || 'font/ttf'};base64,${arrayBufferToBase64(buf)}`
      fontDataUrlCache.set(opt.id, dataUrl)
    } catch {
      return ''
    }
  }
  const fmt = opt.format || 'truetype'
  return `@font-face { font-family: "${opt.family}"; src: url("${dataUrl}") format("${fmt}"); font-display: swap; }`
}
