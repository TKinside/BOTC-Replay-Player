import type { MakerCustomFontAsset } from './types'

export type MakerFontCategory =
  | 'calligraphy'
  | 'ornamental'
  | 'poster'
  | 'gothic-latin'
  | 'system'

export interface MakerFontOption {
  id: string
  labelZh: string
  labelEn: string
  family: string
  cssFallback: string
  kind: 'self-hosted' | 'system'
  category: MakerFontCategory
  tagZh: string
  tagEn: string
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
 * 18 self-hosted SIL OFL fonts (zero external CDN requests) + 5 classic system font stacks.
 * Self-hosted fonts are lazy-loaded only when selected in `/maker` (and embedded losslessly on export).
 */
export const MAKER_FONTS: readonly MakerFontOption[] = [
  // === Calligraphy (书法) ===
  {
    id: 'ma-shan-zheng',
    labelZh: '马善政毛笔楷书',
    labelEn: 'Ma Shan Zheng',
    family: 'MakerMaShanZheng',
    cssFallback: 'KaiTi, serif',
    kind: 'self-hosted',
    category: 'calligraphy',
    tagZh: '毛笔楷书',
    tagEn: 'Brush Kai',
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
    category: 'calligraphy',
    tagZh: '行书飞白',
    tagEn: 'Running Script',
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
    category: 'calligraphy',
    tagZh: '古朴行楷',
    tagEn: 'Classic Hand',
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
    category: 'calligraphy',
    tagZh: '狂草笔锋',
    tagEn: 'Wild Grass',
    url: joinBase('fonts/maker/LiuJianMaoCao-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },

  // === Ornamental & Classical (花饰与古籍) ===
  {
    id: 'zcool-xiaowei',
    labelZh: '站酷小薇体',
    labelEn: 'ZCOOL XiaoWei',
    family: 'MakerZCOOLXiaoWei',
    cssFallback: 'Songti SC, SimSun, serif',
    kind: 'self-hosted',
    category: 'ornamental',
    tagZh: '秀美宋体',
    tagEn: 'Ornate Song',
    url: joinBase('fonts/maker/ZCOOLXiaoWei-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'kaisei-decol',
    labelZh: '解星花饰明朝',
    labelEn: 'Kaisei Decol',
    family: 'MakerKaiseiDecol',
    cssFallback: '"Songti SC", "Microsoft YaHei", serif',
    kind: 'self-hosted',
    category: 'ornamental',
    tagZh: '星点花饰',
    tagEn: 'Dot Serif',
    url: joinBase('fonts/maker/KaiseiDecol-Bold.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'reggae-one',
    labelZh: '锐戟锋芒体',
    labelEn: 'Reggae One',
    family: 'MakerReggaeOne',
    cssFallback: '"Songti SC", "Microsoft YaHei", sans-serif',
    kind: 'self-hosted',
    category: 'ornamental',
    tagZh: '刀锋尖角',
    tagEn: 'Blade Display',
    url: joinBase('fonts/maker/ReggaeOne-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'train-one',
    labelZh: '铁道空心花字',
    labelEn: 'Train One',
    family: 'MakerTrainOne',
    cssFallback: '"Songti SC", "Microsoft YaHei", sans-serif',
    kind: 'self-hosted',
    category: 'ornamental',
    tagZh: '双线镂空',
    tagEn: 'Inline Outline',
    url: joinBase('fonts/maker/TrainOne-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },

  // === Poster & Stylized (潮流与像素) ===
  {
    id: 'smiley-sans',
    labelZh: '得意黑',
    labelEn: 'Smiley Sans',
    family: 'MakerSmileySans',
    cssFallback: '"Microsoft YaHei", sans-serif',
    kind: 'self-hosted',
    category: 'poster',
    tagZh: '斜体海报',
    tagEn: 'Oblique Poster',
    url: joinBase('fonts/maker/SmileySans-Oblique.ttf.woff2'),
    format: 'woff2',
    mime: 'font/woff2',
  },
  {
    id: 'dela-gothic-one',
    labelZh: '重墨黑标题',
    labelEn: 'Dela Gothic One',
    family: 'MakerDelaGothicOne',
    cssFallback: '"Microsoft YaHei", sans-serif',
    kind: 'self-hosted',
    category: 'poster',
    tagZh: '极粗冲击',
    tagEn: 'Ultra Heavy',
    url: joinBase('fonts/maker/DelaGothicOne-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'dot-gothic-16',
    labelZh: '点阵像素体',
    labelEn: 'DotGothic16',
    family: 'MakerDotGothic16',
    cssFallback: '"Microsoft YaHei", monospace',
    kind: 'self-hosted',
    category: 'poster',
    tagZh: '赛博像素',
    tagEn: 'Pixel Grid',
    url: joinBase('fonts/maker/DotGothic16-Regular.ttf'),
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
    category: 'poster',
    tagZh: '圆润方正',
    tagEn: 'Rounded Bold',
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
    category: 'poster',
    tagZh: '俏皮童趣',
    tagEn: 'Playful Pop',
    url: joinBase('fonts/maker/ZCOOLKuaiLe-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },

  // === Gothic & Latin Flourish (西文哥特花体) ===
  {
    id: 'great-vibes',
    labelZh: 'Great Vibes 花体',
    labelEn: 'Great Vibes',
    family: 'MakerGreatVibes',
    cssFallback: 'Georgia, serif',
    kind: 'self-hosted',
    category: 'gothic-latin',
    tagZh: '连笔花体',
    tagEn: 'Copperplate',
    url: joinBase('fonts/great-vibes-latin-400.woff2'),
    format: 'woff2',
    mime: 'font/woff2',
  },
  {
    id: 'unifraktur-maguntia',
    labelZh: 'Unifraktur 哥特体',
    labelEn: 'UnifrakturMaguntia',
    family: 'MakerUnifrakturMaguntia',
    cssFallback: 'Georgia, serif',
    kind: 'self-hosted',
    category: 'gothic-latin',
    tagZh: '中世纪黑体',
    tagEn: 'Blackletter',
    url: joinBase('fonts/maker/UnifrakturMaguntia-Book.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'cinzel-decorative',
    labelZh: 'Cinzel 雕饰罗马',
    labelEn: 'Cinzel Decorative',
    family: 'MakerCinzelDecorative',
    cssFallback: 'Georgia, serif',
    kind: 'self-hosted',
    category: 'gothic-latin',
    tagZh: '铭文花饰',
    tagEn: 'Inscribed Caps',
    url: joinBase('fonts/maker/CinzelDecorative-Bold.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'pirata-one',
    labelZh: 'Pirata 航海哥特',
    labelEn: 'Pirata One',
    family: 'MakerPirataOne',
    cssFallback: 'Georgia, serif',
    kind: 'self-hosted',
    category: 'gothic-latin',
    tagZh: '复古歌德',
    tagEn: 'Gothic Crest',
    url: joinBase('fonts/maker/PirataOne-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },
  {
    id: 'almendra-display',
    labelZh: 'Almendra 秘典体',
    labelEn: 'Almendra Display',
    family: 'MakerAlmendraDisplay',
    cssFallback: 'Georgia, serif',
    kind: 'self-hosted',
    category: 'gothic-latin',
    tagZh: '尖锋秘典',
    tagEn: 'Arcane Serif',
    url: joinBase('fonts/maker/AlmendraDisplay-Regular.ttf'),
    format: 'truetype',
    mime: 'font/ttf',
  },

  // === System Fonts (系统) ===
  {
    id: 'sys-song',
    labelZh: '典籍宋体',
    labelEn: 'Classic Songti',
    family: '"Songti SC", "Noto Serif SC", "STSong", "SimSun", Georgia, serif',
    cssFallback: 'serif',
    kind: 'system',
    category: 'system',
    tagZh: '典雅正体',
    tagEn: 'Serif',
  },
  {
    id: 'sys-kai',
    labelZh: '经典楷体',
    labelEn: 'Classic Kaiti',
    family: '"Kaiti SC", "STKaiti", "KaiTi", "BiauKai", serif',
    cssFallback: 'serif',
    kind: 'system',
    category: 'system',
    tagZh: '传统楷书',
    tagEn: 'Regular Kai',
  },
  {
    id: 'sys-fangsong',
    labelZh: '公文仿宋',
    labelEn: 'FangSong',
    family: '"STFangsong", "FangSong", "Songti SC", serif',
    cssFallback: 'serif',
    kind: 'system',
    category: 'system',
    tagZh: '清瘦古籍',
    tagEn: 'FangSong',
  },
  {
    id: 'sys-hei',
    labelZh: '现代黑体',
    labelEn: 'Modern Sans',
    family: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
    cssFallback: 'sans-serif',
    kind: 'system',
    category: 'system',
    tagZh: '利落无衬线',
    tagEn: 'Sans',
  },
  {
    id: 'sys-garamond',
    labelZh: 'EB Garamond 衬线',
    labelEn: 'EB Garamond',
    family: '"EB Garamond", Georgia, "Songti SC", serif',
    cssFallback: 'serif',
    kind: 'system',
    category: 'system',
    tagZh: '西文典籍',
    tagEn: 'Classic Serif',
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
