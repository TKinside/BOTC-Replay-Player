import {
  MAKER_FRAME_UNIFIED_SAFE,
  resolveFrameImageUrl,
  resolveFrameVariantKey,
  resolveThemeDefaultFrame,
  type MakerFrameVariantKey,
} from './frames'
import { getMakerTheme, scaleInsetForDimensions, type MakerThemeInset } from './themes'
import { hydrateMakerDesign, type MakerDesignConfig, type MakerFrameArtId } from './types'

export type EffectiveSheetFrame =
  | {
      kind: 'frame'
      frameId: MakerFrameArtId
      variant: MakerFrameVariantKey
      url: string
      thickness: number
      thicknessScale: number
      opacity: number
      baseSafeInset: MakerThemeInset
    }
  | { kind: 'corners' }
  | { kind: 'none' }

export interface ResolvedStripPlacement {
  x: number
  top: number
  bottom: number
  legacyClearance: boolean
}

export interface SheetFrameLayout {
  effective: EffectiveSheetFrame
  /** Inset occupied by the active full-page frame (scaled to dims and thickness). All zeros for corners/none. */
  frameInset: MakerThemeInset
  /** Strip positioning relative to sheet outer edges. */
  strip: ResolvedStripPlacement
  /** Unified main content padding already accounting for visible night strips and frame safe box. */
  contentInset: MakerThemeInset
}

/**
 * Single source of truth for full-page frame selection, unified safe-box scaling,
 * night-order strip placement, and main content safe padding.
 */
export function resolveSheetFrameLayout(
  rawDesign: MakerDesignConfig,
  dims: { widthPx: number; heightPx: number },
): SheetFrameLayout {
  const design = rawDesign.frame && rawDesign.nightOrder && rawDesign.roleStyle
    ? rawDesign
    : hydrateMakerDesign(rawDesign)
  const theme = getMakerTheme(design.themeId)
  const baseThemeInset = scaleInsetForDimensions(theme.frontContentInset, dims.widthPx, dims.heightPx)
  const marginScale = Math.max(0.6, Math.min(1.3, design.veilMarginScale ?? 1))
  const themeInset: MakerThemeInset = {
    top: Math.max(18, Math.round(baseThemeInset.top * marginScale)),
    right: Math.max(20, Math.round(baseThemeInset.right * marginScale)),
    bottom: Math.max(16, Math.round(baseThemeInset.bottom * marginScale)),
    left: Math.max(20, Math.round(baseThemeInset.left * marginScale)),
  }

  const variant = resolveFrameVariantKey(dims)
  const frameCfg = design.frame
  const thickness = Math.max(100, Math.min(120, Math.round(frameCfg.thickness || 100)))
  const s = thickness / 100

  let effective: EffectiveSheetFrame
  if (design.ornament.customOverlayUrl?.trim()) {
    effective = { kind: 'corners' }
  } else if (frameCfg.mode === 'none') {
    effective = { kind: 'none' }
  } else if (frameCfg.mode === 'corners') {
    effective = { kind: 'corners' }
  } else if (frameCfg.mode === 'frame' && frameCfg.frameId) {
    const unified = MAKER_FRAME_UNIFIED_SAFE[variant]
    const baseDims =
      variant === 'mobile'
        ? { w: 750, h: 1620 }
        : variant === 'wide'
          ? { w: 1400, h: 900 }
          : { w: 794, h: 1123 }
    const sx = dims.widthPx / baseDims.w
    const sy = dims.heightPx / baseDims.h
    const baseSafeInset: MakerThemeInset = {
      top: Math.round(unified.top * sy),
      right: Math.round(unified.right * sx),
      bottom: Math.round(unified.bottom * sy),
      left: Math.round(unified.left * sx),
    }
    effective = {
      kind: 'frame',
      frameId: frameCfg.frameId,
      variant,
      url: resolveFrameImageUrl(frameCfg.frameId, variant),
      thickness,
      thicknessScale: s,
      opacity: Math.max(0, Math.min(100, frameCfg.opacity)),
      baseSafeInset,
    }
  } else {
    const themeDefault = resolveThemeDefaultFrame(theme)
    if (themeDefault.mode === 'corners') {
      effective = { kind: 'corners' }
    } else {
      const unified = MAKER_FRAME_UNIFIED_SAFE[variant]
      const baseDims =
        variant === 'mobile'
          ? { w: 750, h: 1620 }
          : variant === 'wide'
            ? { w: 1400, h: 900 }
            : { w: 794, h: 1123 }
      const sx = dims.widthPx / baseDims.w
      const sy = dims.heightPx / baseDims.h
      const baseSafeInset: MakerThemeInset = {
        top: Math.round(unified.top * sy),
        right: Math.round(unified.right * sx),
        bottom: Math.round(unified.bottom * sy),
        left: Math.round(unified.left * sx),
      }
      // If user explicitly tweaked frame opacity away from 100 in auto mode, honor it; otherwise use theme default.
      const effOpacity = frameCfg.opacity !== 100 ? Math.max(0, Math.min(100, frameCfg.opacity)) : themeDefault.opacity
      effective = {
        kind: 'frame',
        frameId: themeDefault.frameId,
        variant,
        url: resolveFrameImageUrl(themeDefault.frameId, variant),
        thickness,
        thicknessScale: s,
        opacity: effOpacity,
        baseSafeInset,
      }
    }
  }

  const frameInset: MakerThemeInset =
    effective.kind === 'frame'
      ? {
          top: Math.round(effective.baseSafeInset.top * effective.thicknessScale),
          right: Math.round(effective.baseSafeInset.right * effective.thicknessScale),
          bottom: Math.round(effective.baseSafeInset.bottom * effective.thicknessScale),
          left: Math.round(effective.baseSafeInset.left * effective.thicknessScale),
        }
      : { top: 0, right: 0, bottom: 0, left: 0 }

  const nightCfg = design.nightOrder
  const stripW = Math.max(36, Math.min(72, nightCfg.stripWidth ?? 50))
  const showLeftStrip = design.components.showNightStrips && nightCfg.showFirstNightStrip !== false
  const showRightStrip = design.components.showNightStrips && nightCfg.showOtherNightStrip !== false

  let strip: ResolvedStripPlacement
  if (nightCfg.stripPlacement === 'manual') {
    strip = {
      x: Math.max(0, Math.min(160, Math.round(nightCfg.stripOffsetX || 0))),
      top: Math.max(0, Math.min(480, Math.round(nightCfg.stripTop || 0))),
      bottom: Math.max(0, Math.min(480, Math.round(nightCfg.stripBottom || 0))),
      legacyClearance: false,
    }
  } else if (effective.kind === 'frame') {
    strip = {
      x: 0,
      top: frameInset.top,
      bottom: frameInset.bottom,
      legacyClearance: false,
    }
  } else {
    strip = {
      x: 0,
      top: 0,
      bottom: 0,
      legacyClearance: true,
    }
  }

  let contentInset: MakerThemeInset
  if (effective.kind === 'frame') {
    contentInset = {
      top: Math.max(themeInset.top, frameInset.top + 4),
      bottom: Math.max(themeInset.bottom, frameInset.bottom + 4),
      left: showLeftStrip
        ? Math.max(themeInset.left + stripW, strip.x + stripW + 8, frameInset.left + 8)
        : Math.max(themeInset.left, frameInset.left + 8),
      right: showRightStrip
        ? Math.max(themeInset.right + stripW, strip.x + stripW + 8, frameInset.right + 8)
        : Math.max(themeInset.right, frameInset.right + 8),
    }
  } else if (nightCfg.stripPlacement === 'manual') {
    contentInset = {
      top: themeInset.top,
      bottom: themeInset.bottom,
      left: showLeftStrip ? Math.max(themeInset.left, strip.x + stripW + 8) : themeInset.left,
      right: showRightStrip ? Math.max(themeInset.right, strip.x + stripW + 8) : themeInset.right,
    }
  } else {
    contentInset = {
      top: themeInset.top,
      bottom: themeInset.bottom,
      left: themeInset.left + (showLeftStrip ? stripW : 0),
      right: themeInset.right + (showRightStrip ? stripW : 0),
    }
  }

  return {
    effective,
    frameInset,
    strip,
    contentInset,
  }
}
