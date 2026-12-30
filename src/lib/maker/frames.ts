import { MAKER_ASSET_VERSION, type MakerThemeSpec } from './themes'
import type { MakerFrameArtId } from './types'

export type MakerFrameVariantKey = 'a4' | 'mobile' | 'wide'

export interface MakerFrameSafeArea {
  top: number
  right: number
  bottom: number
  left: number
}

export interface MakerFrameArtSpec {
  id: MakerFrameArtId
  nameZh: string
  nameEn: string
  kind: 'scenic' | 'ornamental'
  thumb: string
  variants: Record<MakerFrameVariantKey, { file: string; safe: MakerFrameSafeArea }>
}

/**
 * Unified safe box per canvas aspect family (reference base pixels).
 * Every built-in frame fits within these bounds so switching frames never shifts night strips or body text.
 */
export const MAKER_FRAME_UNIFIED_SAFE: Readonly<Record<MakerFrameVariantKey, MakerFrameSafeArea>> = {
  a4: { top: 112, right: 64, bottom: 104, left: 64 },
  mobile: { top: 152, right: 60, bottom: 144, left: 60 },
  wide: { top: 96, right: 92, bottom: 88, left: 92 },
}

export const MAKER_FRAME_ARTS: readonly MakerFrameArtSpec[] = [
  {
    id: 'frame-fog-clocktower',
    nameZh: '雾都钟楼',
    nameEn: 'Fog Clocktower',
    kind: 'scenic',
    thumb: 'frame-fog-clocktower-thumb.webp',
    variants: {
      a4: { file: 'frame-fog-clocktower-a4.webp', safe: { top: 107, right: 20, bottom: 48, left: 20 } },
      mobile: { file: 'frame-fog-clocktower-mobile.webp', safe: { top: 115, right: 40, bottom: 62, left: 40 } },
      wide: { file: 'frame-fog-clocktower-wide.webp', safe: { top: 85, right: 38, bottom: 29, left: 38 } },
    },
  },
  {
    id: 'frame-rust-gearway',
    nameZh: '锈钟迷廊',
    nameEn: 'Rust Gearway',
    kind: 'scenic',
    thumb: 'frame-rust-gearway-thumb.webp',
    variants: {
      a4: { file: 'frame-rust-gearway-a4.webp', safe: { top: 69, right: 29, bottom: 70, left: 29 } },
      mobile: { file: 'frame-rust-gearway-mobile.webp', safe: { top: 82, right: 45, bottom: 82, left: 45 } },
      wide: { file: 'frame-rust-gearway-wide.webp', safe: { top: 47, right: 85, bottom: 48, left: 84 } },
    },
  },
  {
    id: 'frame-jade-mountains',
    nameZh: '千里江山',
    nameEn: 'Jade Mountains',
    kind: 'scenic',
    thumb: 'frame-jade-mountains-thumb.webp',
    variants: {
      a4: { file: 'frame-jade-mountains-a4.webp', safe: { top: 106, right: 54, bottom: 86, left: 47 } },
      mobile: { file: 'frame-jade-mountains-mobile.webp', safe: { top: 91, right: 58, bottom: 73, left: 57 } },
      wide: { file: 'frame-jade-mountains-wide.webp', safe: { top: 94, right: 88, bottom: 70, left: 88 } },
    },
  },
  {
    id: 'frame-misty-lighthouse',
    nameZh: '雾海孤灯',
    nameEn: 'Misty Lighthouse',
    kind: 'scenic',
    thumb: 'frame-misty-lighthouse-thumb.webp',
    variants: {
      a4: { file: 'frame-misty-lighthouse-a4.webp', safe: { top: 106, right: 27, bottom: 99, left: 27 } },
      mobile: { file: 'frame-misty-lighthouse-mobile.webp', safe: { top: 127, right: 47, bottom: 119, left: 46 } },
      wide: { file: 'frame-misty-lighthouse-wide.webp', safe: { top: 88, right: 44, bottom: 85, left: 44 } },
    },
  },
  {
    id: 'frame-baroque-gilt',
    nameZh: '巴洛克烫金',
    nameEn: 'Baroque Gilt',
    kind: 'ornamental',
    thumb: 'frame-baroque-gilt-thumb.webp',
    variants: {
      a4: { file: 'frame-baroque-gilt-a4.webp', safe: { top: 104, right: 59, bottom: 104, left: 59 } },
      mobile: { file: 'frame-baroque-gilt-mobile.webp', safe: { top: 108, right: 61, bottom: 110, left: 61 } },
      wide: { file: 'frame-baroque-gilt-wide.webp', safe: { top: 84, right: 50, bottom: 83, left: 50 } },
    },
  },
  {
    id: 'frame-astral-codex',
    nameZh: '星座秘典',
    nameEn: 'Astral Codex',
    kind: 'ornamental',
    thumb: 'frame-astral-codex-thumb.webp',
    variants: {
      a4: { file: 'frame-astral-codex-a4.webp', safe: { top: 46, right: 15, bottom: 35, left: 15 } },
      mobile: { file: 'frame-astral-codex-mobile.webp', safe: { top: 51, right: 16, bottom: 40, left: 16 } },
      wide: { file: 'frame-astral-codex-wide.webp', safe: { top: 48, right: 15, bottom: 45, left: 15 } },
    },
  },
  {
    id: 'frame-plum-scroll',
    nameZh: '寒梅卷轴',
    nameEn: 'Plum Scroll',
    kind: 'ornamental',
    thumb: 'frame-plum-scroll-thumb.webp',
    variants: {
      a4: { file: 'frame-plum-scroll-a4.webp', safe: { top: 106, right: 56, bottom: 108, left: 56 } },
      mobile: { file: 'frame-plum-scroll-mobile.webp', safe: { top: 115, right: 62, bottom: 115, left: 62 } },
      wide: { file: 'frame-plum-scroll-wide.webp', safe: { top: 84, right: 45, bottom: 84, left: 44 } },
    },
  },
  {
    id: 'frame-laurel-crest',
    nameZh: '月桂纹章',
    nameEn: 'Laurel Crest',
    kind: 'ornamental',
    thumb: 'frame-laurel-crest-thumb.webp',
    variants: {
      a4: { file: 'frame-laurel-crest-a4.webp', safe: { top: 88, right: 68, bottom: 79, left: 68 } },
      mobile: { file: 'frame-laurel-crest-mobile.webp', safe: { top: 77, right: 59, bottom: 69, left: 59 } },
      wide: { file: 'frame-laurel-crest-wide.webp', safe: { top: 84, right: 62, bottom: 83, left: 62 } },
    },
  },
]

const BASE = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
  ? import.meta.env.BASE_URL
  : '/'

function cleanBase(): string {
  return BASE.endsWith('/') ? BASE : `${BASE}/`
}

export function getMakerFrameArt(id: MakerFrameArtId): MakerFrameArtSpec {
  return MAKER_FRAME_ARTS.find((f) => f.id === id) ?? MAKER_FRAME_ARTS[0]!
}

export function resolveFrameVariantKey(dims: { widthPx: number; heightPx: number }): MakerFrameVariantKey {
  const ratio = dims.widthPx / Math.max(1, dims.heightPx)
  if (ratio > 1.2) return 'wide'
  if (ratio < 0.6) return 'mobile'
  return 'a4'
}

export function resolveFrameImageUrl(id: MakerFrameArtId, variant: MakerFrameVariantKey): string {
  const spec = getMakerFrameArt(id)
  return `${cleanBase()}maker-frames/${spec.variants[variant].file}?v=${MAKER_ASSET_VERSION}`
}

export function resolveFrameThumbUrl(id: MakerFrameArtId): string {
  const spec = getMakerFrameArt(id)
  return `${cleanBase()}maker-frames/${spec.thumb}?v=${MAKER_ASSET_VERSION}`
}

export function resolveThemeDefaultFrame(
  theme: MakerThemeSpec,
): { mode: 'frame'; frameId: MakerFrameArtId; opacity: number } | { mode: 'corners' } {
  if (theme.category === 'cyber') {
    return { mode: 'corners' }
  }
  if (theme.isDark) {
    return {
      mode: 'frame',
      frameId: theme.category === 'astral' ? 'frame-astral-codex' : 'frame-baroque-gilt',
      opacity: 100,
    }
  }
  if (theme.category === 'gothic' || theme.id === 'storybook-fairytale') {
    return { mode: 'frame', frameId: 'frame-fog-clocktower', opacity: 100 }
  }
  if (
    theme.id === 'fantasy-steampunk' ||
    theme.id === 'classic-brass-compass' ||
    theme.id === 'astral-alchemy'
  ) {
    return { mode: 'frame', frameId: 'frame-rust-gearway', opacity: 100 }
  }
  if (
    theme.id === 'guofeng-crimson-scroll' ||
    theme.id === 'guofeng-huadeng' ||
    theme.id === 'guofeng-amber-tea'
  ) {
    return { mode: 'frame', frameId: 'frame-plum-scroll', opacity: 100 }
  }
  if (theme.category === 'guofeng') {
    return { mode: 'frame', frameId: 'frame-jade-mountains', opacity: 100 }
  }
  if (theme.id === 'fantasy-ocean-chart' || theme.id === 'fantasy-frost-pine') {
    return { mode: 'frame', frameId: 'frame-misty-lighthouse', opacity: 100 }
  }
  if (theme.category === 'astral') {
    return { mode: 'frame', frameId: 'frame-astral-codex', opacity: 100 }
  }
  if (theme.category === 'minimal') {
    return { mode: 'frame', frameId: 'frame-laurel-crest', opacity: 72 }
  }
  return { mode: 'frame', frameId: 'frame-baroque-gilt', opacity: 100 }
}
